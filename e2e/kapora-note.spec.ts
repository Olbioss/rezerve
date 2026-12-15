import { expect, test } from "@playwright/test";
import { Client } from "pg";

/**
 * What a booking's page says about a paid kapora, by how far off the
 * appointment is when the page is opened. Two paid bookings are written
 * straight into the Pro demo: paying is iyzico's part, covered elsewhere.
 * playwright.config.ts has already refused anything but a local database.
 */
const ORG = "org_rezerve_demo";
const HOUR_MS = 3_600_000;
const REFUNDABLE = /iptal ederseniz kaporanız iade edilir/;
const NO_REFUND =
  "Randevuya 24 saatten az kaldığı için iptal ederseniz kapora işletmede kalır.";

const created: string[] = [];
let ahead = "";
let inside = "";

/**
 * A paid booking about `hoursAhead` from now. The demo has bookings of its
 * own, so a time already taken moves on a few minutes until one is free.
 */
async function paidBooking(db: Client, hoursAhead: number): Promise<string> {
  const { rows } = await db.query(
    "select id from services where organization_id = $1 limit 1",
    [ORG]
  );
  for (let step = 0; step < 40; step++) {
    const startsAt = new Date(
      Date.now() + hoursAhead * HOUR_MS + step * 7 * 60_000
    );
    try {
      const inserted = await db.query(
        `insert into bookings (organization_id, service_id, customer_name,
           customer_email, starts_at, ends_at, status, deposit_cents,
           payment_transaction_id)
         values ($1, $2, 'Kapora Testi', 'kapora@test.dev', $3, $4,
           'confirmed', 30000, 'e2e-kapora-note')
         returning id`,
        [ORG, rows[0].id, startsAt, new Date(startsAt.getTime() + 5 * 60_000)]
      );
      created.push(inserted.rows[0].id);
      return inserted.rows[0].id;
    } catch (err) {
      if ((err as { code?: string }).code !== "23P01") throw err;
    }
  }
  throw new Error("No free time for the test booking");
}

test.beforeAll(async () => {
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  ahead = await paidBooking(db, 48);
  inside = await paidBooking(db, 3);
  await db.end();
});

test.afterAll(async () => {
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  await db.query("delete from bookings where id = any($1::uuid[])", [created]);
  await db.end();
});

test("with more than a day to go, the page gives the refund deadline", async ({
  page,
}) => {
  await page.goto(`/r/demo/onay/${ahead}`);
  await expect(page.getByText(REFUNDABLE)).toBeVisible();
});

test("inside the day, it promises no refund", async ({ page }) => {
  await page.goto(`/r/demo/onay/${inside}`);
  await expect(page.getByText(NO_REFUND)).toBeVisible();
  await expect(page.getByText(REFUNDABLE)).toHaveCount(0);
});
