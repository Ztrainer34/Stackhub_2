-- +goose Up

-- Company pages (e.g. the Clay page that holds its Claybooks) as opposed to
-- people. Explore stacks filters on it ("Profile type") and shows a "Company
-- page" badge. Set by hand (SQL editor or a script), never over HTTP.
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS is_company BOOLEAN NOT NULL DEFAULT false;

-- +goose Down

ALTER TABLE profiles DROP COLUMN IF EXISTS is_company;
