-- Student accounts saved by the admin edit form lost their role (it became NULL). Login, the
-- first-access email and the SellBridge bridge only accept role = 'user', so restore it.
-- Staff always carry a role name (admin, support_agent, support_supervisor), so they are untouched.
UPDATE "user" SET "role" = 'user' WHERE "role" IS NULL OR btrim("role") = '';
