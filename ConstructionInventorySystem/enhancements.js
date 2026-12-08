/* Shared order tools, stock actions, payments, and business analysis. */
(() => {
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[char]));
  const money = value => new Intl.NumberFormat("en-IN", {style:"currency", currency:"INR", minimumFractionDigits:0, maximumFractionDigits:2}).format(Number(value) || 0);
  let cache = {products:[], orders:[], customers:[], suppliers:[], payments:[], movements:[], settings:{}};
  let preferredCustomer = 0;
  let loadFailed = false;

  async function api(path, method="GET", data) {
    const response = await fetch("/api" + path, {method, headers:{"Content-Type":"application/json"}, body:data === undefined ? undefined : JSON.stringify(data)});
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "The request could not be completed.");
    return result;
  }
  function toast(message, error=false) {
    const el = $("toast");
    if (!el) return;
    el.textContent = message;
    el.classList.toggle("error", error);
    el.classList.add("show");
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => el.classList.remove("show"), 3600);
  }
  async function load() {
    try {
      if (window.inventoryRefresh) await window.inventoryRefresh();
      [cache.products, cache.orders, cache.customers, cache.suppliers, cache.payments, cache.movements, cache.settings] = await Promise.all([
        api("/products"), api("/orders"), api("/customers"), api("/suppliers"), api("/payments"), api("/movements"), api("/settings")
      ]);
      loadFailed = false;
      document.body.classList.remove("is-loading");
      renderAnalysis();
      for (const [id, key] of [["gst-number","gstNumber"],["invoice-prefix","invoicePrefix"],["low-stock-default","lowStockDefault"]]) {
        if ($(id) && cache.settings[key] != null && document.activeElement !== $(id)) $(id).value = cache.settings[key];
      }
      if ($("gst-enabled")) $("gst-enabled").checked = !!cache.settings.gstEnabled;
    } catch (error) {
      document.body.classList.remove("is-loading");
      if (!loadFailed) toast(`Could not refresh the latest records. ${error.message}`, true);
      loadFailed = true;
    }
  }

  function field(label, name, type="text", value="", attrs="") {
    return `<label>${esc(label)}<input name="${esc(name)}" type="${esc(type)}" value="${esc(value)}" ${attrs}></label>`;
  }
  function selectField(label, name, options, value) {
    return `<label>${esc(label)}<select name="${esc(name)}">${options.map(option => `<option value="${esc(option.value)}" ${String(option.value)===String(value)?"selected":""}>${esc(option.label)}</option>`).join("")}</select></label>`;
  }
  function modal(title, html, onSubmit, options={}) {
    let layer = $("extra-modal");
    if (!layer) {
      layer = document.createElement("div");
      layer.id = "extra-modal";
      layer.className = "modal-overlay";
      layer.innerHTML = '<section class="modal" role="dialog" aria-modal="true" aria-labelledby="extra-title"><div class="modal-header"><div><p class="eyebrow">BUSINESS MANAGEMENT</p><h2 id="extra-title"></h2></div><button type="button" class="close-button" data-extra-close aria-label="Close">×</button></div><form id="extra-form"></form></section>';
      document.body.append(layer);
      layer.addEventListener("click", event => {
        if (event.target === layer) layer.classList.remove("open");
        if (event.target.closest("[data-extra-close]")) layer.classList.remove("open");
      });
      layer.addEventListener("submit", async event => {
        if (event.target.id !== "extra-form") return;
        event.preventDefault();
        const submit = event.target.querySelector('[type="submit"]');
        const error = event.target.querySelector("[role=alert]");
        submit.disabled = true;
        submit.textContent = "Saving…";
        error.hidden = true;
        try {
          await event.target._onSubmit(event.target);
          layer.classList.remove("open");
          await load();
          toast("Changes saved.");
        } catch (problem) {
          error.textContent = problem.message || "The request could not be completed.";
          error.hidden = false;
        } finally {
          submit.disabled = false;
          submit.textContent = event.target._submitLabel || "Save";
        }
      });
    }
    $("extra-title").textContent = title;
    const form = $("extra-form");
    form.innerHTML = html + '<p class="form-error" role="alert" hidden></p>' + (options.readOnly
      ? '<div class="modal-actions"><button type="button" class="secondary-button" data-extra-close>Close</button></div>'
      : `<div class="modal-actions"><button type="button" class="secondary-button" data-extra-close>Cancel</button><button type="submit" class="primary-button">${esc(options.submitLabel || "Save")}</button></div>`);
    form._onSubmit = onSubmit || (async () => {});
    form._submitLabel = options.submitLabel || "Save";
    layer.classList.add("open");
    layer.querySelector("input,select,button")?.focus();
  }
  function optionsForProducts() {
    return cache.products.filter(product => product.quantity > 0).map(product => ({value:product.id,label:`${product.name} · ${product.quantity} ${product.unit} in stock`}));
  }
  function productRow() {
    const available = optionsForProducts();
    const first = available[0];
    const price = cache.products.find(product => product.id === Number(first?.value))?.price || 0;
    return `<div class="line-row">${selectField("Product","productId[]",available,first?.value)}${field("Quantity","quantity[]","number",1,"min=1 step=any required")}${field("Unit price (₹)","unitPrice[]","number",price,"min=0 step=any required")}<button type="button" class="secondary-button" data-remove-line>Remove</button></div>`;
  }
  function showNewOrder() {
    const customers = cache.customers.map(customer => ({value:customer.id,label:customer.name}));
    if (!customers.length || !optionsForProducts().length) {
      toast("Add a customer and an in-stock product before creating an order.", true);
      return;
    }
    modal("Create customer order", selectField("Customer","customerId",customers,preferredCustomer || customers[0].value) + '<button type="button" class="link-button" id="new-customer-inline">+ Add a new customer</button><div id="order-lines">' + productRow() + '</div><button type="button" class="secondary-button" id="add-order-line">+ Add another product</button><p id="stock-hint" class="form-hint">Stock is checked before the order is saved.</p>' + field("Delivery charge (₹)","deliveryCharge","number",0,"min=0 step=any") + field("Discount (₹)","discount","number",0,"min=0 step=any") + field("Delivery address","address") + field("Vehicle / delivery note","vehicleNote") + field("Amount paid now (₹)","paidNow","number",0,"min=0 step=any") + selectField("Payment method","paymentMethod",["Cash","UPI","Cheque"].map(value=>({value,label:value})),"Cash") + '<p id="order-total-preview" class="order-total-preview">Enter quantities to review the order total.</p>', async form => {
      const lines = [...form.querySelectorAll(".line-row")].map(row => ({
        productId:Number(row.querySelector('[name="productId[]"]').value),
        quantity:Number(row.querySelector('[name="quantity[]"]').value),
        unitPrice:Number(row.querySelector('[name="unitPrice[]"]').value)
      }));
      await api("/orders","POST",{customerId:Number(form.elements.customerId.value),lines,deliveryCharge:Number(form.elements.deliveryCharge.value||0),discount:Number(form.elements.discount.value||0),address:form.elements.address.value,vehicleNote:form.elements.vehicleNote.value,paidNow:Number(form.elements.paidNow.value||0),paymentMethod:form.elements.paymentMethod.value});
      preferredCustomer = 0;
    }, {submitLabel:"Create order"});
    updateOrderPreview();
  }
  function updateOrderPreview() {
    const form = $("extra-form"), preview = $("order-total-preview");
    if (!form || !preview) return;
    const subtotal = [...form.querySelectorAll(".line-row")].reduce((total,row) => total + Number(row.querySelector('[name="quantity[]"]').value||0) * Number(row.querySelector('[name="unitPrice[]"]').value||0), 0);
    const delivery = Number(form.elements.deliveryCharge?.value||0), discount = Number(form.elements.discount?.value||0);
    preview.textContent = `Items ${money(subtotal)} · Delivery ${money(delivery)} · Discount ${money(discount)} · Order total ${money(Math.max(0,subtotal+delivery-discount))}`;
  }

  function actionClick(event) {
    const button = event.target.closest("[data-pay-order],[data-view-order],[data-edit-product],[data-adjust-stock],[data-delete-customer],[data-customer-detail],[data-edit-customer],[data-edit-supplier],[data-delete-supplier],[data-delete-order],[data-restock]");
    if (!button) return;
    const id = button.dataset.payOrder || button.dataset.viewOrder || button.dataset.editProduct || button.dataset.adjustStock || button.dataset.deleteCustomer || button.dataset.customerDetail || button.dataset.editCustomer || button.dataset.editSupplier || button.dataset.deleteSupplier || button.dataset.deleteOrder || button.dataset.restock;
    if (button.hasAttribute("data-pay-order")) {
      const order = cache.orders.find(item => item.id === id);
      if (!order || order.status === "Cancelled") return;
      const balance = Math.max(0, Number(order.amount)-Number(order.paid||0));
      if (!balance) return toast("This order is already fully paid.");
      return modal(`Record payment · ${id}`, `<p class="form-hint">${esc(order.customer)} · Balance due ${money(balance)}</p>` + field("Payment amount (₹)","amount","number",balance,`min="0.01" max="${balance}" step="0.01" required`) + selectField("Payment method","method",["Cash","UPI","Cheque"].map(value=>({value,label:value})),"Cash") + field("Payment date","date","date",new Date().toISOString().slice(0,10),"required") + '<label class="inline-check"><input type="checkbox" name="full"> Mark the remaining balance as paid</label>', async form => {
        const amount = form.elements.full.checked ? balance : Number(form.elements.amount.value);
        await api(`/orders/${encodeURIComponent(id)}/payments`,"POST",{amount,method:form.elements.method.value,date:form.elements.date.value});
      }, {submitLabel:"Save payment"});
    }
    if (button.hasAttribute("data-view-order")) {
      const order = cache.orders.find(item => item.id === id);
      if (!order) return;
      const payments = cache.payments.filter(payment => payment.orderId === id);
      const lines = (order.lines||[]).map(line=>`<tr><td>${esc(line.productName)}</td><td>${Number(line.quantity).toLocaleString("en-IN")}</td><td>${money(line.unitPrice)}</td><td>${money(line.quantity*line.unitPrice)}</td></tr>`).join("") || '<tr><td colspan="4" class="empty-state">Older order: item details are not available.</td></tr>';
      return modal(`Order details · ${id}`, `<p class="form-hint">${esc(order.customer)} · ${esc(order.date)} ${esc(order.time||"")}</p><div class="table-container"><table><thead><tr><th>Item</th><th>Quantity</th><th>Unit price</th><th>Line total</th></tr></thead><tbody>${lines}</tbody></table></div><div class="detail-summary"><p>Items ${money(order.subtotal||order.amount)}</p><p>Delivery ${money(order.deliveryCharge)}</p><p>Discount ${money(order.discount)}</p><p><strong>Order total ${money(order.amount)}</strong></p><p>Paid ${money(order.paid)} · Balance ${money(Math.max(0,order.amount-(order.paid||0)))}</p></div><p>${esc(order.address||"No delivery address")} · ${esc(order.vehicleNote||"No vehicle note")}</p><h3 class="section-subheading">Payment history</h3>${payments.map(payment=>`<p>${esc(payment.date)} · ${esc(payment.method)} · ${money(payment.amount)}</p>`).join("")||'<p class="form-hint">No payments recorded.</p>'}<button type="button" class="secondary-button" id="print-extra-invoice">Print invoice</button>`, null, {readOnly:true});
    }
    if (button.hasAttribute("data-edit-product")) {
      const product = cache.products.find(item => item.id === Number(id));
      if (!product) return;
      return modal("Edit product",field("Product name","name","text",product.name,"required")+field("Category","category","text",product.category,"required")+field("Quantity","quantity","number",product.quantity,"min=0 step=any required")+field("Unit","unit","text",product.unit,"required")+field("Selling price (₹)","price","number",product.price,"min=0 step=any required")+field("Cost price (₹)","cost","number",product.cost||0,"min=0 step=any")+field("Minimum stock level","minimum","number",product.minimum,"min=0 step=any required"), form => api(`/products/${product.id}`,"PUT",Object.fromEntries(new FormData(form))), {submitLabel:"Save product"});
    }
    if (button.hasAttribute("data-adjust-stock") || button.hasAttribute("data-restock")) {
      const product = cache.products.find(item => item.id === Number(id));
      if (!product) return;
      return modal(`Adjust stock · ${product.name}`,`<p class="form-hint">Current stock: ${product.quantity} ${esc(product.unit)}</p>`+field("Quantity","quantity","number",1,"min=0.01 step=any required")+selectField("Adjustment","direction",[{value:"in",label:"Add stock"},{value:"out",label:"Reduce stock"}],"in")+selectField("Reason","reason",["Purchase","Damage","Correction"].map(value=>({value,label:value})),"Purchase"),form=>api("/stock-adjustments","POST",{productId:product.id,quantity:Number(form.elements.quantity.value),direction:form.elements.direction.value,reason:form.elements.reason.value}),{submitLabel:"Save adjustment"});
    }
    if (button.hasAttribute("data-delete-order") || button.hasAttribute("data-delete-customer") || button.hasAttribute("data-delete-supplier")) {
      const kind = button.hasAttribute("data-delete-order") ? "order" : button.hasAttribute("data-delete-customer") ? "customer" : "supplier";
      const confirmText = kind === "order" ? "Delete this cancelled order and its invoice record?" : `Delete this ${kind}? This cannot be undone.`;
      return modal(`Delete ${kind}`,`<p>${confirmText}</p>`,async()=>api(`/${kind}s/${encodeURIComponent(id)}`,"DELETE"),{submitLabel:`Delete ${kind}`});
    }
    if (button.hasAttribute("data-edit-customer") || button.hasAttribute("data-edit-supplier")) {
      const kind = button.hasAttribute("data-edit-customer") ? "customers" : "suppliers";
      const record = cache[kind].find(item=>item.id===Number(id));
      if (!record) return;
      const html = kind === "customers"
        ? field("Customer name","name","text",record.name,"required")+field("Phone number","phone","tel",record.phone)+field("Location","location","text",record.location)
        : field("Supplier name","name","text",record.name,"required")+field("Contact person","contact","text",record.contact)+field("Phone number","phone","tel",record.phone)+field("Materials supplied","materials","text",record.materials);
      return modal(`Edit ${kind === "customers" ? "customer" : "supplier"}`,html,form=>api(`/${kind}/${record.id}`,"PUT",Object.fromEntries(new FormData(form))),{submitLabel:"Save changes"});
    }
    if (button.hasAttribute("data-customer-detail")) {
      const customer = cache.customers.find(item=>item.id===Number(id));
      if (!customer) return;
      const orders = cache.orders.filter(order=>order.customerId===customer.id||order.customer===customer.name);
      const active = orders.filter(order=>order.status!=="Cancelled");
      const total = active.reduce((sum,order)=>sum+Number(order.amount),0);
      const due = active.reduce((sum,order)=>sum+Math.max(0,Number(order.amount)-Number(order.paid||0)),0);
      return modal(customer.name,`<p>${esc(customer.phone||"No phone number")} · ${esc(customer.location||"No location")}</p><div class="detail-summary"><p>Order value <strong>${money(total)}</strong></p><p>Balance due <strong>${money(due)}</strong></p></div><h3 class="section-subheading">Order history</h3>${orders.map(order=>`<p>${esc(order.id)} · ${esc(order.date)} · ${money(order.amount)} · ${esc(order.status)}</p>`).join("")||'<p class="form-hint">No orders yet.</p>'}`,null,{readOnly:true});
    }
  }

  function getRangeOrders() {
    const range = $("analysis-range")?.value || "This Month";
    const today = new Date();
    let from = new Date(today.getFullYear(),today.getMonth(),1);
    if (range === "Today") from = new Date(today.getFullYear(),today.getMonth(),today.getDate());
    if (range === "This Week") { from = new Date(today.getFullYear(),today.getMonth(),today.getDate()); from.setDate(from.getDate()-((from.getDay()+6)%7)); }
    if (range === "This Year") from = new Date(today.getFullYear(),0,1);
    if (range === "Custom" && $("analysis-from")?.value) from = new Date(`${$("analysis-from").value}T00:00:00`);
    let to = new Date(today.getFullYear(),today.getMonth(),today.getDate());
    if (range === "Custom" && $("analysis-to")?.value) to = new Date(`${$("analysis-to").value}T00:00:00`);
    const iso = date => `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}`;
    const fromDate = iso(from), toDate = iso(to);
    const orders = cache.orders.filter(order=>order.status!=="Cancelled"&&String(order.date)>=fromDate&&String(order.date)<=toDate);
    return {range,fromDate,toDate,orders};
  }
  function listRows(target, rows, emptyMessage) {
    if (!target) return;
    target.innerHTML = rows.length ? rows.map(row=>`<div class="analysis-row"><span>${row.label}</span><strong>${row.value}</strong></div>`).join("") : `<p class="empty-state">${esc(emptyMessage)}</p>`;
  }
  function renderAnalysis() {
    const root = $("analysis");
    if (!root) return;
    const {range,fromDate,toDate,orders} = getRangeOrders();
    const revenue = orders.reduce((sum,order)=>sum+Number(order.amount||0),0);
    const lineOrders = orders.filter(order=>Array.isArray(order.lines)&&order.lines.length);
    const cost = lineOrders.reduce((sum,order)=>sum+order.lines.reduce((lineSum,line)=>lineSum+Number(line.cost||0)*Number(line.quantity||0),0),0);
    const costKnown = lineOrders.some(order=>order.lines.some(line=>Number(line.cost)>0));
    const outstanding = orders.reduce((sum,order)=>sum+Math.max(0,Number(order.amount||0)-Number(order.paid||0)),0);
    const cards = [
      ["Revenue",money(revenue),`${orders.length} active order${orders.length===1?"":"s"}`],
      ["Estimated cost",costKnown?money(cost):"Not set",costKnown?`${lineOrders.length} order${lineOrders.length===1?"":"s"} with item details`:"Enter product cost prices to estimate"],
      ["Estimated gross profit",costKnown?money(revenue-cost):"Not set","Revenue less recorded item costs"],
      ["Outstanding balance",money(outstanding),"Amount still due on these orders"]
    ];
    $("analysis-summary").innerHTML = cards.map(([label,value,note])=>`<article class="stat-card analysis-card"><div class="stat-top"><span>${label}</span></div><h2>${value}</h2><p class="stat-description">${note}</p></article>`).join("");
    const products = new Map(), categories = new Map(), customers = new Map(), daily = new Map();
    for (const order of orders) {
      customers.set(order.customer||"Unknown customer",(customers.get(order.customer||"Unknown customer")||0)+Number(order.amount||0));
      daily.set(order.date||"Undated",(daily.get(order.date||"Undated")||0)+Number(order.amount||0));
      for (const line of order.lines||[]) {
        const amount = Number(line.quantity||0)*Number(line.unitPrice||0);
        const product = cache.products.find(item=>item.id===line.productId);
        const category = product?.category||"Other";
        const old = products.get(line.productName)||{amount:0,quantity:0};
        products.set(line.productName,{amount:old.amount+amount,quantity:old.quantity+Number(line.quantity||0)});
        categories.set(category,(categories.get(category)||0)+amount);
      }
    }
    listRows($("analysis-products"),[...products].sort((a,b)=>b[1].amount-a[1].amount).slice(0,6).map(([name,value])=>({label:`${esc(name)} <small>${value.quantity.toLocaleString("en-IN")} sold</small>`,value:money(value.amount)})),"No product sales recorded in this period.");
    listRows($("analysis-categories"),[...categories].sort((a,b)=>b[1]-a[1]).map(([name,value])=>({label:esc(name),value:money(value)})),"No category sales recorded in this period.");
    listRows($("analysis-customers"),[...customers].sort((a,b)=>b[1]-a[1]).slice(0,6).map(([name,value])=>({label:esc(name),value:money(value)})),"No customer orders recorded in this period.");
    const last30 = new Date(); last30.setDate(last30.getDate()-30);
    const soldRecently = new Set(cache.orders.filter(order=>order.status!=="Cancelled"&&new Date(`${order.date}T00:00:00`)>=last30).flatMap(order=>(order.lines||[]).map(line=>line.productId)));
    listRows($("analysis-slow-stock"),cache.products.filter(product=>!soldRecently.has(product.id)).sort((a,b)=>Number(a.quantity)-Number(b.quantity)).map(product=>({label:`${esc(product.name)} <small>${esc(product.category)} · ${Number(product.quantity).toLocaleString("en-IN")} ${esc(product.unit)} available</small>`,value:money(Number(product.quantity)*Number(product.cost??product.price))})),"All listed products sold within the last 30 days.");
    const chart = $("analysis-sales-chart");
    const entries = [...daily].sort((a,b)=>a[0].localeCompare(b[0]));
    const max = Math.max(1,...entries.map(([,value])=>value));
    chart.innerHTML = entries.length ? entries.map(([date,value])=>`<div class="sales-bar-row"><span>${esc(date)}</span><div role="img" aria-label="${money(value)} sales"><i style="width:${Math.max(2,value/max*100)}%"></i></div><b>${money(value)}</b></div>`).join("") : '<p class="empty-state">No sales recorded for this period.</p>';
    $("analysis-period-label")?.replaceChildren(document.createTextNode(`${range} · ${fromDate} to ${toDate}`));
    const note = root.querySelector(".analysis-note");
    if (note) note.textContent = costKnown ? "Profit is estimated from the cost prices saved on order line items. Delivery charges and discounts are not allocated by product." : "Enter cost prices on your products to see a profit estimate. Older orders without item details cannot be included in that estimate.";
  }
  function exportCsv(filename, rows) {
    const csv = rows.map(row=>row.map(value=>'"'+String(value??"").replace(/"/g,'""')+'"').join(",")).join("\r\n");
    const link = document.createElement("a");
    const url = URL.createObjectURL(new Blob(["\uFEFF"+csv],{type:"text/csv;charset=utf-8"}));
    link.href=url; link.download=filename; link.click(); setTimeout(()=>URL.revokeObjectURL(url),1000);
  }

  function init() {
    document.body.classList.add("is-loading");
    ["add-order-button","dashboard-new-order"].forEach(id=>{
      const button=$(id);
      if (!button) return;
      const replacement=button.cloneNode(true);
      button.replaceWith(replacement);
      replacement.addEventListener("click",showNewOrder);
    });
    document.addEventListener("click",actionClick);
    document.addEventListener("click",event=>{
      if (event.target.closest("#add-order-line")) $("order-lines")?.insertAdjacentHTML("beforeend",productRow());
      if (event.target.closest("[data-remove-line]")) event.target.closest(".line-row")?.remove();
      if (event.target.id === "new-customer-inline") {
        modal("Add customer",field("Customer name","name","text","","required")+field("Phone number","phone","tel")+field("Location","location"),async form=>{
          const customer=await api("/customers","POST",Object.fromEntries(new FormData(form)));
          await load(); preferredCustomer=customer.id; setTimeout(showNewOrder,0);
        },{submitLabel:"Save customer"});
      }
      if (event.target.id === "print-extra-invoice") window.print();
      if (event.target.closest("#dashboard-record-payment")) document.querySelector("#billing .page-heading .primary-button")?.click();
    });
    document.addEventListener("input",event=>{
      if (event.target.closest("#extra-form") && ["quantity[]","unitPrice[]","deliveryCharge","discount"].includes(event.target.name)) updateOrderPreview();
    });
    document.addEventListener("change",event=>{
      if (event.target.name === "productId[]") {
        const row=event.target.closest(".line-row"), product=cache.products.find(item=>item.id===Number(event.target.value));
        if (row && product) row.querySelector('[name="unitPrice[]"]').value=product.price;
        updateOrderPreview();
      }
      if (["analysis-range","analysis-from","analysis-to"].includes(event.target.id)) renderAnalysis();
      if (event.target.id === "analysis-range") {
        const custom = event.target.value === "Custom";
        $("analysis-from").disabled=!custom; $("analysis-to").disabled=!custom;
      }
    });
    document.addEventListener("click",event=>{
      if (event.target.id === "export-orders") exportCsv("orders.csv",[["Order","Date","Customer","Amount","Paid","Balance","Status"],...cache.orders.map(order=>[order.id,order.date,order.customer,order.amount,order.paid||0,Math.max(0,order.amount-(order.paid||0)),order.status])]);
      if (event.target.id === "export-payments") exportCsv("payments.csv",[["Order","Date","Method","Amount"],...cache.payments.map(payment=>[payment.orderId,payment.date,payment.method,payment.amount])]);
      if (event.target.id === "export-analysis") {
        const {range,fromDate,toDate,orders}=getRangeOrders();
        exportCsv("business-analysis.csv",[["Report period",range],["From",fromDate],["To",toDate],[],["Order","Date","Customer","Revenue","Paid","Balance","Status"],...orders.map(order=>[order.id,order.date,order.customer,order.amount,order.paid||0,Math.max(0,order.amount-(order.paid||0)),order.status])]);
      }
      if (event.target.closest("#add-order-line")) updateOrderPreview();
    });
    document.querySelector("#orders-table-body")?.addEventListener("change",event=>{
      const select=event.target.closest("[data-update-order]");
      if (select && select.value==="Cancelled") {
        const order=cache.orders.find(item=>item.id===select.dataset.updateOrder);
        if (!confirm("Cancel this order? Its reserved stock will be returned to inventory.")) select.value=order?.status||"Pending";
      }
    },true);
    document.addEventListener("click",event=>{
      const heading=event.target.closest("#inventory thead th");
      if (!heading) return;
      const index=[...heading.parentElement.children].indexOf(heading), key={0:"name",2:"quantity",3:"price"}[index];
      if (!key) return;
      const body=$("inventory-table-body"), rows=[...body.rows], ascending=heading.dataset.dir!=="asc";
      heading.dataset.dir=ascending?"asc":"desc";
      rows.sort((a,b)=>{
        const left=key==="name"?a.cells[0].innerText:a.cells[index].innerText.replace(/[^0-9.]/g,"");
        const right=key==="name"?b.cells[0].innerText:b.cells[index].innerText.replace(/[^0-9.]/g,"");
        return (key==="name"?left.localeCompare(right):Number(left)-Number(right))*(ascending?1:-1);
      }).forEach(row=>body.append(row));
    });
    const history=document.createElement("button");
    history.type="button"; history.className="secondary-button"; history.textContent="Stock history";
    history.addEventListener("click",()=>modal("Stock history",cache.movements.slice().reverse().map(movement=>`<div class="analysis-row"><span>${esc(movement.date)} · ${esc(movement.productName)}<small>${esc(movement.reason)}</small></span><strong>${movement.direction==="in"?"+":"−"}${Number(movement.quantity).toLocaleString("en-IN")}</strong></div>`).join("")||'<p class="empty-state">No stock movements recorded yet.</p>',null,{readOnly:true}));
    $("inventory")?.querySelector(".page-heading")?.append(history);
    const payment=document.createElement("button");
    payment.type="button"; payment.className="primary-button"; payment.textContent="Record payment";
    payment.addEventListener("click",()=>{
      const orders=cache.orders.filter(order=>order.status!=="Cancelled"&&Number(order.amount)>Number(order.paid||0));
      if (!orders.length) return toast("There are no outstanding payments.");
      const options=orders.map(order=>({value:order.id,label:`${order.id} · ${order.customer} · ${money(order.amount-order.paid)}`}));
      modal("Record payment",selectField("Order","orderId",options,orders[0].id)+field("Payment amount (₹)","amount","number",orders[0].amount-(orders[0].paid||0),"min=0.01 step=0.01 required")+selectField("Payment method","method",["Cash","UPI","Cheque"].map(value=>({value,label:value})),"Cash")+field("Payment date","date","date",new Date().toISOString().slice(0,10),"required"),form=>api(`/orders/${encodeURIComponent(form.elements.orderId.value)}/payments`,"POST",{amount:Number(form.elements.amount.value),method:form.elements.method.value,date:form.elements.date.value}),{submitLabel:"Save payment"});
    });
    $("billing")?.querySelector(".page-heading")?.append(payment);
    const reports=$("reports");
    if (reports) reports.querySelector(".page-heading")?.insertAdjacentHTML("beforeend",'<div class="report-actions"><button id="export-orders" class="secondary-button" type="button">Export orders CSV</button><button id="export-payments" class="secondary-button" type="button">Export payments CSV</button></div>');
    const range=$("analysis-range");
    if (range) { $("analysis-from").disabled=true; $("analysis-to").disabled=true; }
    const day=new Date();
    if ($("today-date")) $("today-date").textContent=day.toLocaleDateString("en-IN",{weekday:"short",day:"numeric",month:"short",year:"numeric"});
    const syncPage=()=>{
      const page=location.hash.slice(1), target=$(page);
      if (!target) return;
      document.querySelectorAll(".page-section").forEach(section=>section.classList.toggle("active",section===target));
      document.querySelectorAll(".nav-link[data-page]").forEach(link=>link.classList.toggle("active",link.dataset.page===page));
      const link=document.querySelector(`.nav-link[data-page="${page}"]`);
      if ($("breadcrumb-page")) $("breadcrumb-page").textContent=link?.textContent.trim()||page;
    };
    window.addEventListener("hashchange",syncPage);
    syncPage();
    load();
    setInterval(load,15000);
  }
  document.addEventListener("DOMContentLoaded",init);
})();
