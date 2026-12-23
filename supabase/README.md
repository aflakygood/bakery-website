# Ordering backend setup

The website's `/admin` page and checkout form use the Supabase project configured in `supabase/config.toml`.

1. Apply the SQL migrations in `drizzle/migrations/` to that project, in filename order.
2. In Supabase Authentication, enable the Google provider and configure its Google OAuth client. In Google Cloud, add `https://tgixzvlzoqqtnchejpvo.supabase.co/auth/v1/callback` as an authorized redirect URI. Add the deployed site's `/admin` URL to Supabase's allowed redirect URLs.
3. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in the Render static-site environment. Use the same values locally in a non-committed `.env` file.
4. Deploy `create-checkout` and `confirm-order` as Supabase Edge Functions, and set the `HELCIM_API_TOKEN` Edge Function secret before opening pre-orders.
5. In Render's Redirects/Rewrites settings, add a `/*` → `/index.html` **Rewrite** so direct visits to `/admin` load the React app.

The owner role migrations (`0001_google_admin.sql`, `0020_additional_admin_emails.sql`, `0022_admin_email_with_dot.sql`) grant admin access only to `aflakygood@gmail.com`, `ayushbajaj29@gmail.com`, and `gargshreya01@gmail.com` / `garg.shreya01@gmail.com` (the same Gmail account) after those accounts sign in with Google. The allow-list compares exact strings, so list the address exactly as Google returns it (Gmail ignores dots, the database does not). The role is granted only once the account's email is confirmed. To add another admin, replace the trigger function and backfill with a new migration listing the extra email.

The full pickup address shown after payment is not stored in a migration. Set it once in the Supabase SQL editor:
`insert into public.private_settings (key, value) values ('pickup_address', '<address>') on conflict (key) do update set value = excluded.value, updated_at = now();`
`0021_security_hardening.sql` also deactivates the old `nintynine` discount code; create any replacement test code from the dashboard, not in a migration.

## Name-based discounts

Apply `drizzle/migrations/0013_name_discounts.sql`, then redeploy both
`check-discount` and `create-checkout` and publish the updated frontend.
The migration adds six active 10% discounts: Shail, Urmi, Dayana, Sheenu,
Sowjanya, and Sasi. The entire checkout name must match, ignoring capitalization
and leading/trailing spaces (for example, `sHaIl` qualifies, but `Shail Patel`
does not). The customer's name is preserved on the order.

Existing parenthesized codes, such as `Ayush (friends)`, still work.
Only codes with `match_name = true` can also match a name without parentheses.
Discounts are validated and calculated server-side during checkout.

## Deleting menu items

Apply `drizzle/migrations/0014_archive_menu_items.sql` before publishing the
updated frontend, then redeploy `create-checkout`.

In `/admin`, choose **delete item**, confirm, then **save changes**.
**Discard** restores the item before saving. Unsaved new items can be removed
without confirmation. Saved items are archived: they disappear from the menu,
cannot be used in new checkouts, and are not copied when starting the next drop.
Existing orders, product images, and shared-stock reservations are preserved.
Admin sold counts still include archived items in their stock group.
Deletion uses the existing database `has_role` admin policy; no new grants are
needed. `item_remaining` deliberately continues to include archived group members.

To check authorization, retained reservations/history, and next-drop copying,
run `psql "$TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/archive-menu-items.sql`
against a migrated test database with permission to `SET ROLE authenticated`.
The test rolls back its fixtures and changes.

## Item variations

Apply `drizzle/migrations/0015_item_variants.sql` before publishing the updated
frontend, then redeploy `create-checkout`.

In `/admin`, choose **+ add variation** on any item and enter a label and price
for each option (up to 12). On the menu, "+" on that item opens a picker (modal
on desktop, bottom sheet on phones) instead of adding directly. The item shows
"from $lowest"; its own price field is ignored while it has variations. Prices
are always resolved server-side by `create-checkout`. Variations are copied to
the next drop.

`drizzle/migrations/0016_seed_item_variants.sql` (apply after 0015) gives existing
cookie items a "3 piece pack" $8.99 / "6 piece pack" $15.99 choice and focaccia
items a "mini" $8 / "8"x8"" $24 choice, and drops the "(3p)" / "(8"x8")" suffix
from their names. It skips items that already have variations.

All variations of an item share that item's spots (and stock group), one spot
per unit, and the per-order min/max apply to the combined quantity. Order lines
are named "item name — variation label".

## Future drop

Apply `drizzle/migrations/0017_future_drop.sql` **before** publishing the updated
frontend, then redeploy `create-checkout`. The frontend filters on the new
`drops.is_draft` column, so the site errors if it ships before the migration.

`/admin` has three tabs: **future drop**, **this drop**, **previous drops**. The
future drop is a `drops` row with `is_draft = true`, so it can be planned (details,
schedule, items, photos, stock groups) without touching the live drop. Customers
can't read it (RLS) or order from it (`create-checkout` rejects drafts), and it
never counts as the latest drop. Only one future drop exists at a time.

- **plan a future drop** (`create_future_drop`) copies the current menu with 0 spots.
- **make current drop** (`publish_future_drop`) closes the current drop (it moves to
  previous drops with its orders) and makes the planned drop the latest. It goes
  live at its own open time; with no open time it stays hidden until one is set.
- **discard future drop** deletes the draft and its items.

## Manual orders

Apply `drizzle/migrations/0023_manual_orders.sql` and `0024_manual_order_instagram.sql`
and deploy the `manual-order` Edge Function (`supabase functions deploy manual-order`) **before** publishing the frontend;
the **add a manual order** form on the "this drop" tab calls it. It uses the same
`GMAIL_USER` / `GMAIL_APP_PASSWORD` secrets as `confirm-order`.

For orders that come in by WhatsApp or phone call. The owner picks the items (with
any variation), overrides the quantity and price of each line, and can add free-form
custom lines. Name and email are required; the customer gets the usual confirmation
email. The menu's min/max per order do not apply, and the form only warns when an
item goes over its remaining spots. An optional whole-number **discount %** applies to
the whole order (saved in `discount_percent`, with `subtotal_cents` before it and
`total_cents` after it). **preview order** opens a popup with the full order; nothing
is saved or emailed until **confirm order** is pressed there.

- Orders are saved with `orders.source` (`whatsapp`, `instagram`, `phone`, `other`; website
  orders are `website`) and shown with that label in the orders list.
- The owner chooses **not paid yet** or **paid · zelle / cash / card** per order. The
  method is saved in `orders.payment_method` (website orders leave it empty). Unpaid
  orders have status `unpaid`; pick how they paid and press **mark paid**, in the orders
  list or later under previous drops. Both go through `manual-order` (owner role
  checked there), never straight from the browser.
- `item_remaining` counts `unpaid` orders against stock, like paid ones.
- Free-form custom lines are stored with `custom: true` and never count toward a
  menu item's sold total.
- Previous drops list unpaid orders too. A drop's header shows paid orders and revenue
  first, then "N not paid yet" with their total, which is not counted as revenue until
  the order is marked paid.

## Emailing a drop's orders

Deploy the `email-orders` Edge Function (`supabase functions deploy email-orders`)
before publishing the frontend. No migration is needed; it uses the same `GMAIL_USER` /
`GMAIL_APP_PASSWORD` secrets as `confirm-order`.

**email all orders** (on the "this drop" orders list and on each previous drop) sends
`aflakygood@gmail.com` one email for that drop. It lists every order (contact details,
source, paid/not-paid status, lines, discount, total), then a **total to make** section
with the combined quantity of each menu item (variations broken out, free-form custom
items listed separately). Test orders and abandoned checkouts are left out. The browser
sends only the drop id; the owner role is checked in the function and the recipient
(`ORDERS_EMAIL` in `_shared/ordersSummary.ts`) is fixed there.

## Extra pickup line

Apply `drizzle/migrations/0025_drop_extra_note.sql` **before** publishing the frontend
(it adds `drops.extra_note` and `drops.extra_note_enabled`). In the admin drop details, tick
"show an extra line under the location", type the text (200 characters max) and save. It shows
under the pickup location on the homepage drop card and the preorder page, only while the box is
ticked and the text is not empty. It belongs to that drop alone: new and planned drops start with
it off.

## Pickup time choices

Apply `drizzle/migrations/0026_pickup_slots.sql` **before** deploying the edge functions or
publishing the frontend (it adds `drops.pickup_options` and `orders.pickup_slot`), then redeploy
`create-checkout`, `confirm-order`, `manual-order` and `email-orders`. In the admin drop details,
add up to 6 pickup times under "pickup time choices". When a drop has any, checkout shows them as
radio buttons (the first is selected by default); with none, checkout is unchanged. The chosen time
is stored on the order, validated server-side against the drop's list, shown on the confirmation
screen and in the customer's email (which then has no date in its subject), in the current drop's
orders list, in the manual order form, and in the "email all orders" summary, which also adds a
"to make" list per pickup time. Previous-drops lists don't show it. Each drop has its own list, so
new and planned drops start with none.
