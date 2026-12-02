# TestingApp Expense Tracker API

Node.js/Express backend for the React Native expense tracker. It uses a separate MySQL database named `expense_tracker`; the existing `ai_devfactory` database is not changed.

## Local setup

1. Start MySQL in XAMPP.
2. Copy `.env.example` to `.env`. Set `DB_USER` and `DB_PASSWORD` to your local MySQL credentials, then set a private `JWT_SECRET`.
3. From this folder, run `npm install`, then `npm run db:init` to create the database and tables.
4. Run `npm run dev`. The API listens on port `5001` (kept separate from the AI-DevFactory backend); use `http://localhost:5001` for local development.

The React Native app uses phone OTP login. In development, the API response includes the OTP so it can be tested without an SMS provider. Production sends app OTPs through MSG91's Flow API; configure `MSG91_AUTH_KEY` and `MSG91_FLOW_TEMPLATE_ID` before starting the backend in production. The approved MSG91 flow template must contain a `VAR1` placeholder for the OTP.

The web admin dashboard uses password login and does not send SMS. Set `ADMIN_MOBILE` and a unique `ADMIN_PASSWORD` of at least 16 characters in the backend environment (including Render); never commit the password or send it in chat. Admin password login is limited to five failed attempts per IP every 15 minutes. Admin endpoints require a token for the configured mobile number. The dashboard can create, edit and delete users, transactions, finance records and notification preferences. Deleting a user also deletes that user's related app data; the configured admin account cannot be deleted.

## Production setup

- For Aiven MySQL, set `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, and `DB_NAME` from the service connection details. Set `DB_SSL=true` and provide Aiven's CA certificate in `DB_SSL_CA` so the connection is encrypted and certificate-verified.
- Import the private MySQL dump into the selected Aiven database with the MySQL CLI. Keep the dump out of GitHub; it contains user and financial records.
- On Render, set `NODE_ENV=production`, a random `JWT_SECRET` with at least 32 characters, `ADMIN_MOBILE`, `ADMIN_PASSWORD` (at least 16 characters), `CORS_ORIGINS` to the exact admin site origin, and the MSG91 variables for app OTP delivery. Add credentials only through Render's environment settings, never to the repository.
- Set the admin static site's `VITE_API_BASE_URL` to the backend's HTTPS `onrender.com` URL and redeploy the static site.

## Lifetime access payments

New OTP-registered and admin-created accounts start with app access pending; accounts already in the database keep their default active status. After OTP verification, a user can start one free 7-day trial. When the trial expires, the app requires lifetime access; admins can set each account to active or pending from the Users table. The fixed lifetime price is ₹499.

- Direct APK installs use the configured UPI ID and QR, then submit a UTR for manual admin checking. Set `UPI_ID` in `.env` to the recipient account's valid UPI ID before deployment. If it is blank or invalid, UPI payment instructions and UTR submissions are disabled.
- Google Play installs use the one-time product `testingapp_lifetime_499` and Play Billing. Set up that active product in Play Console at ₹499, then configure `GOOGLE_PLAY_PACKAGE_NAME`, `GOOGLE_PLAY_PRODUCT_ID`, and `GOOGLE_PLAY_SERVICE_ACCOUNT_FILE`.
- The service-account JSON file must be stored outside the repository. Enable the Google Play Developer API and grant the service account access to the app in Play Console. The backend verifies and acknowledges the purchase with Google before it appears as verified for admin approval.
- Run `npm run db:init` after updating the backend. This safely adds access columns to existing databases and creates the payment request table.

## Tables created

- `users` — mobile, profile name/photo, monthly budget
- `otp_verifications` — hashed, expiring OTPs and failed-attempt tracking
- `transactions` — income/expense records, optional receipt URI and stable per-user client IDs for retry-safe imports
- `category_budgets`
- `savings_goals`
- `finance_accounts`
- `bills`
- `notification_preferences`
- `subscription_payment_requests` — payment references, Google Play verification and admin review status

All personal records are scoped to the authenticated user. Never send or store a plaintext OTP outside local development.

## API routes

Public:

- `GET /` — service status
- `GET /api/health` — database health check
- `POST /api/auth/otp/send` — `{ "mobile": "9876543210" }`
- `POST /api/auth/otp/resend` — resend an OTP
- `POST /api/auth/otp/verify` — `{ "mobile": "9876543210", "otp": "1234" }`
- `POST /api/auth/admin/login` — `{ "mobile": "9876543210", "password": "..." }`

Authenticated routes use `Authorization: Bearer <token>`:

- `GET /api/subscription/status` — account access and payment instructions
- `POST /api/subscription/trial` — start the account's one-time 7-day free trial
- `POST /api/subscription/requests` — submit a UPI UTR or verified Google Play purchase
- `GET`, `PATCH /api/profile`
- `GET`, `POST /api/transactions`
- `GET`, `PUT`, `DELETE /api/transactions/:id`
- `DELETE /api/transactions` — clear this account's transactions
- `GET /api/analytics/summary?month=YYYY-MM`
- `GET`, `PUT /api/finance/modules`
- `GET /api/admin/overview`
- `GET /api/admin/subscription-requests?status=pending&limit=&offset=`
- `PATCH /api/admin/subscription-requests/:id` — `{ "action": "approve" | "reject" }`
- `GET`, `POST /api/admin/users`
- `PATCH /api/admin/users/:id/access` — `{ "accessStatus": "active" | "pending" }`
- `GET /api/admin/users/:id/activity` — transaction totals, recent activity and finance record counts
- `PATCH`, `DELETE /api/admin/users/:id`
- `GET`, `PATCH /api/admin/users/:userId/notification-preferences`
- `GET /api/admin/transactions?search=&month=&type=&limit=&offset=`
- `POST /api/admin/transactions`
- `PATCH`, `DELETE /api/admin/transactions/:id`
- `GET /api/admin/finance/:module?userId=`
- `GET /api/admin/tables` — schema table descriptions and live row counts
- `GET /api/admin/tables/:tableName/rows?search=&limit=&offset=` — paginated, read-only table preview
- `POST /api/admin/finance/:module`
- `PATCH`, `DELETE /api/admin/finance/:module/:userId/:id`
- `GET /api/admin/tables`

Finance `:module` values are `categoryBudgets`, `goals`, `accounts`, and `bills`. Categories are stored on transactions and category budgets; there is no separate categories table.

The React Native app uses these endpoints after OTP login. Its first successful login merges existing local profile, transactions and finance data into MySQL; old AsyncStorage records are retained as a device backup. Transaction imports use the unique `(user_id, client_id)` key to make retries safe. Run `npm run db:init` after updating the backend to apply this additive schema migration to an existing database.

The admin table browser only exposes approved app data columns. It masks OTP mobile numbers, never reveals `otp_verifications` hashes, and shows image-presence status instead of profile/receipt image blobs. Use the Users, Transactions and Finance sections for edits.

For physical-device testing, connect the phone and PC to the same Wi-Fi, use the PC's LAN IP in the mobile `src/config/api.ts` and admin `VITE_API_BASE_URL`, keep the backend listening on all interfaces, and allow inbound port `5001` through Windows Firewall.
