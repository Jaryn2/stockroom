# Stockroom

Stockroom models a small part of warehouse work: putting the right boxes on a cart and recording what happens next. The sample products are fictional practice records, not Frito-Lay data.

## Try the main task

Sign in as `worker`. Create an order for 12 boxes of trail mix. The starting sample stock is 8. Click **Pick available stock**. The app picks 8, leaves 4 missing, and marks the order as a shortage.

Open **Stock & approvals**. Request an increase of 4 boxes and write a reason such as "Recount found four boxes on the next shelf." The stock count does not change yet.

Sign out and sign in as `manager`. Approve the request. Go back to the order and pick the remaining boxes. The order becomes ready. Only then can it be marked loaded.

If you already used some sample stock, your counts may differ. The app keeps its data between restarts.

## Where the code lives

| Part | File | Job |
| --- | --- | --- |
| Page | `web/src/App.tsx` | Forms, order cards, stock table, and activity list |
| Browser requests | `web/src/api.ts` | Sends JSON, includes the CSRF token, and shows server errors |
| Request routes | `src/main/java/com/jaryn/stockroom/Api.java` | Accepts and validates requests |
| Business rules | `src/main/java/com/jaryn/stockroom/StockService.java` | Creates orders, picks stock, approves changes, and writes history |
| Sign-in | `src/main/java/com/jaryn/stockroom/SecurityConfig.java` | Worker and manager roles, sessions, and password checks |
| Database | `src/main/resources/schema.sql` | Tables, links, constraints, and starting products |

## Follow a pick request

The page sends an order ID, its current version, and a new request key. The server checks that the account is signed in and the request has a valid CSRF token.

`StockService.move` starts a transaction. It locks the request key, then the order. If the key was already used for this same task, it returns the order without picking again. If it belongs to a different task, it returns a conflict.

Next it compares the version. A version is a counter that goes up each time the order changes. If the page has an old version, the server asks the user to refresh.

The service locks each product row in SKU order. That prevents two workers from taking the same stock. Using the same lock order also reduces deadlock risk when two orders share several products.

For each line, it takes the smaller of the missing quantity and the available stock. It reduces `on_hand` and increases `picked` in the same transaction. It marks the order ready only if every line is complete. It also records who made the change.

If anything fails, the transaction rolls back. The stock count and pick list stay together.

## The database in plain words

`products` holds the shelf count. `orders` holds the customer and status. `order_items` links an order to the products and quantities it needs. This split lets one order contain several products.

`adjustments` holds proposed stock changes. `audit` holds the activity record. `request_keys` remembers handled create and pick requests.

```sql
UPDATE products
SET on_hand = on_hand - ?, version = version + 1
WHERE sku = ?;
```

The question marks are parameter slots. Java supplies the values separately. This prevents text from a form from becoming executable SQL.

## Why approval checks happen on the server

The worker screen does not show approval buttons. That alone is not enough. Someone could send a request directly. Spring Security rejects the review route unless the account has the manager role.

A pending adjustment also remembers the product version. If stock changes before the manager approves, the old request is rejected. That forces a fresh count instead of approving stale information. The database rejects negative stock too.

## Checks that matter

The full workflow suite tests a shortage, manager approval, a second pick, and loading. It also tests invalid quantities, loading before picking, an old order version, an old stock count, a repeated request, and two workers picking the same product at the same time.

The tests use separate PostgreSQL test databases. They send real HTTP requests to the Java server. They are not screenshots or mocked examples of what the app should do.

## Choices and limits

This uses Spring JDBC with explicit SQL rather than an object-relational mapper. There are few tables, and seeing the SQL makes the transaction and lock behavior easier to learn.

The two accounts are demo accounts loaded from configuration. There is no account registration, password reset, real warehouse integration, barcode hardware, order cancellation, or shipping carrier connection. The last 100 orders and activity entries are displayed. A real business app would need pagination, separate real accounts, backups, and production access rules.

The server prevents duplicate order creation and picking when a caller reuses its request key. A new key means a new action. Stock change requests can still be submitted twice; each needs review, and an old stock version prevents both from being approved against the same count.

## Practice explaining it

Explain what a transaction protects here. Explain how the version counter differs from the request key. Explain why the manager check belongs on the server. Then change a sample quantity and predict the result before clicking Pick.
