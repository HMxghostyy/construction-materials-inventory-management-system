# Sri Maruthi Inventory System

## Start the app

1. Install Node.js if `node` is not recognized in Command Prompt.
2. Double-click `start.bat`.
3. Your default browser opens the app automatically. If the app is already running, double-clicking `start.bat` opens it again in the browser.
4. Keep the terminal window open while using the app. Close it to stop the server.

The app stores its records in `data.json` beside `server.js`. This is a local, single-business setup; the server listens only on `127.0.0.1`.

## Data safety

The server saves through a temporary file and atomic rename. Before the first save each day, it copies the previous data file to `backups/data-YYYY-MM-DD.json`. Keep the app folder and backups together and copy backups to separate storage periodically. If the data file is corrupted, the server stops and leaves it untouched so a backup can be restored.

## Orders, payments, and stock

Orders support multiple product lines, stock checks, partial payments, and delivery notes. Stock is deducted when an order is created and restored when it is cancelled. Use the Inventory page to adjust stock; each adjustment requires a reason and is retained in Stock History. Delivered legacy orders are treated as paid during migration because the old version had no payment ledger.

## Structure

`server.js` contains the local API and persistence. `script.js` contains the original dashboard rendering and forms. `enhancements.js` contains the added API-driven actions, dialogs, order tools, and analytics. `style.css` contains layout and responsive styling.
