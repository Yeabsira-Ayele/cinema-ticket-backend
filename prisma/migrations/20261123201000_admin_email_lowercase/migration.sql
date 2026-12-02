ALTER TABLE "AdminUser"
ADD CONSTRAINT "AdminUser_email_lowercase_check"
CHECK ("email" = lower("email"));
