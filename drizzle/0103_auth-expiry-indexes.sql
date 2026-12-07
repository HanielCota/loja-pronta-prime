CREATE INDEX "session_expiry_idx" ON "session" USING btree ("expires_at","id");--> statement-breakpoint
CREATE INDEX "verification_expiry_idx" ON "verification" USING btree ("expires_at","id");