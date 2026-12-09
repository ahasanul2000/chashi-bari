import { MigrationInterface, QueryRunner } from "typeorm";

export class Phase3Sales1796798720436 implements MigrationInterface {
    name = 'Phase3Sales1796798720436'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "account" ("id" SERIAL NOT NULL, "name" character varying NOT NULL, "type" character varying NOT NULL DEFAULT 'cash', "number" character varying, "active" boolean NOT NULL DEFAULT true, "isDefault" boolean NOT NULL DEFAULT false, "sortOrder" integer NOT NULL DEFAULT '0', "note" text, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_54115ee388cdb6d86bb4bf5b2ea" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_414d4052f22837655ff312168c" ON "account"  ("name") `);
        await queryRunner.query(`CREATE TABLE "account_entry" ("id" SERIAL NOT NULL, "date" date NOT NULL, "kind" character varying NOT NULL, "amount" numeric(14,2) NOT NULL, "refType" character varying, "refId" integer, "refCode" character varying, "note" text, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "accountId" integer NOT NULL, "createdById" integer, CONSTRAINT "PK_74bfe9719cc41ee40a01deb637c" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_0985a1ab19c31c936633b73f7c" ON "account_entry"  ("date") `);
        await queryRunner.query(`CREATE INDEX "IDX_03598b439cc5059bcf9b3350f2" ON "account_entry"  ("accountId", "date") `);
        await queryRunner.query(`CREATE TABLE "account_transfer" ("id" SERIAL NOT NULL, "code" character varying NOT NULL, "date" date NOT NULL, "amount" numeric(14,2) NOT NULL DEFAULT '0', "fee" numeric(14,2) NOT NULL DEFAULT '0', "note" text, "voidedAt" TIMESTAMP WITH TIME ZONE, "voidReason" text, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "fromAccountId" integer NOT NULL, "toAccountId" integer NOT NULL, "createdById" integer, CONSTRAINT "CHK_0b72e72bbc19d556894f3fb259" CHECK ("fromAccountId" <> "toAccountId"), CONSTRAINT "PK_3b959a286b97fc83be6cec239a9" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_9dbd88496e3f4a3da6360aab14" ON "account_transfer"  ("code") `);
        await queryRunner.query(`CREATE INDEX "IDX_a7bfd67262c7d47a65ebe7897f" ON "account_transfer"  ("date") `);
        await queryRunner.query(`CREATE TABLE "expense" ("id" SERIAL NOT NULL, "code" character varying NOT NULL, "date" date NOT NULL, "amount" numeric(14,2) NOT NULL DEFAULT '0', "payee" character varying, "note" text, "voidedAt" TIMESTAMP WITH TIME ZONE, "voidReason" text, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "typeId" integer NOT NULL, "accountId" integer NOT NULL, "createdById" integer, CONSTRAINT "PK_edd925b450e13ea36197c9590fc" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_f565045df520fa78c0509ef9ab" ON "expense"  ("code") `);
        await queryRunner.query(`CREATE INDEX "IDX_74afce11886f545980dde124d5" ON "expense"  ("date") `);
        await queryRunner.query(`CREATE TABLE "delivery_zone" ("id" SERIAL NOT NULL, "name" character varying NOT NULL, "charge" numeric(14,2) NOT NULL DEFAULT '0', "baseWeightGrams" integer NOT NULL DEFAULT '1000', "extraPerKg" numeric(14,2) NOT NULL DEFAULT '0', "sortOrder" integer NOT NULL DEFAULT '0', "active" boolean NOT NULL DEFAULT true, "isDefault" boolean NOT NULL DEFAULT false, CONSTRAINT "PK_8a390f981b91bfca80510b43511" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_e9ff4f51a901155f1db80f75bf" ON "delivery_zone"  ("name") `);
        await queryRunner.query(`CREATE TABLE "sales_order" ("id" SERIAL NOT NULL, "code" character varying NOT NULL, "channel" character varying NOT NULL, "status" character varying NOT NULL, "date" date NOT NULL, "saleDate" date, "customerName" character varying, "customerPhone" character varying, "address" text, "district" character varying, "subtotal" numeric(14,2) NOT NULL DEFAULT '0', "deliveryCharge" numeric(14,2) NOT NULL DEFAULT '0', "discount" numeric(14,2) NOT NULL DEFAULT '0', "total" numeric(14,2) NOT NULL DEFAULT '0', "finalTotal" numeric(14,2), "trackingCode" character varying, "codAmount" numeric(14,2), "codCollected" numeric(14,2), "courierCharge" numeric(14,2) NOT NULL DEFAULT '0', "codCharge" numeric(14,2) NOT NULL DEFAULT '0', "returnCharge" numeric(14,2) NOT NULL DEFAULT '0', "packagingCost" numeric(14,2) NOT NULL DEFAULT '0', "returnReceivedAt" TIMESTAMP WITH TIME ZONE, "confirmedAt" TIMESTAMP WITH TIME ZONE, "shippedAt" TIMESTAMP WITH TIME ZONE, "closedAt" TIMESTAMP WITH TIME ZONE, "note" text, "cancelReason" text, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), "customerId" integer, "sourceId" integer, "warehouseId" integer NOT NULL, "zoneId" integer, "courierId" integer, "createdById" integer, CONSTRAINT "PK_1631a193003bfc4297c61ba38ba" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_ff1c52af574cd2a0318b650e68" ON "sales_order"  ("code") `);
        await queryRunner.query(`CREATE INDEX "IDX_6ecdb0650f50a4c0102453f9bf" ON "sales_order"  ("channel") `);
        await queryRunner.query(`CREATE INDEX "IDX_aca0795b6fb71eda91b0d8bb38" ON "sales_order"  ("status") `);
        await queryRunner.query(`CREATE INDEX "IDX_b666832df588e5f281456313e9" ON "sales_order"  ("date") `);
        await queryRunner.query(`CREATE INDEX "IDX_ed80ea569fd56058027f90bfaa" ON "sales_order"  ("saleDate") `);
        await queryRunner.query(`CREATE INDEX "IDX_5a70589370c1d2115575caca19" ON "sales_order"  ("customerPhone") `);
        await queryRunner.query(`CREATE INDEX "IDX_0dfa600333d56cec6d50046d0d" ON "sales_order"  ("trackingCode") `);
        await queryRunner.query(`CREATE TABLE "sales_order_item" ("id" SERIAL NOT NULL, "quantity" numeric(14,3) NOT NULL DEFAULT '0', "unitPrice" numeric(14,2) NOT NULL DEFAULT '0', "lineTotal" numeric(14,2) NOT NULL DEFAULT '0', "unitCost" numeric(14,4), "returnedQty" numeric(14,3) NOT NULL DEFAULT '0', "damagedQty" numeric(14,3) NOT NULL DEFAULT '0', "orderId" integer NOT NULL, "variantId" integer NOT NULL, CONSTRAINT "PK_5375fbf5198189315567b87c2be" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "order_event" ("id" SERIAL NOT NULL, "fromStatus" character varying, "toStatus" character varying NOT NULL, "note" text, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "orderId" integer NOT NULL, "userId" integer, CONSTRAINT "PK_394b0d7613180ebee9028e9aaa1" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_c7692d881f326d48552256e4f5" ON "order_event"  ("orderId") `);
        await queryRunner.query(`CREATE TABLE "customer_payment" ("id" SERIAL NOT NULL, "code" character varying NOT NULL, "date" date NOT NULL, "kind" character varying NOT NULL DEFAULT 'receive', "amount" numeric(14,2) NOT NULL DEFAULT '0', "note" text, "voidedAt" TIMESTAMP WITH TIME ZONE, "voidReason" text, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "customerId" integer, "orderId" integer, "accountId" integer NOT NULL, "createdById" integer, CONSTRAINT "PK_1af087c643bcb1d0f6203ff97ea" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_ad1087825f54551d78b866c175" ON "customer_payment"  ("code") `);
        await queryRunner.query(`CREATE INDEX "IDX_03f4c7d120f98f8256ecd4ba36" ON "customer_payment"  ("date") `);
        await queryRunner.query(`CREATE TABLE "courier_payout" ("id" SERIAL NOT NULL, "code" character varying NOT NULL, "date" date NOT NULL, "amount" numeric(14,2) NOT NULL DEFAULT '0', "reference" character varying, "note" text, "voidedAt" TIMESTAMP WITH TIME ZONE, "voidReason" text, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "courierId" integer NOT NULL, "accountId" integer NOT NULL, "createdById" integer, CONSTRAINT "PK_b59c0c2c7e57a9ca2e11e807a77" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_2b96aecce561af62881f04243c" ON "courier_payout"  ("code") `);
        await queryRunner.query(`CREATE INDEX "IDX_f2b36b49522ba60428ce707556" ON "courier_payout"  ("date") `);
        await queryRunner.query(`CREATE TABLE "courier_payout_item" ("id" SERIAL NOT NULL, "amount" numeric(14,2) NOT NULL, "payoutId" integer NOT NULL, "orderId" integer NOT NULL, CONSTRAINT "PK_2413e7d9fff8bb7427cd08e8aa4" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_db6185e2086556a218f19bc808" ON "courier_payout_item"  ("orderId") `);
        await queryRunner.query(`ALTER TABLE "supplier_payment" ADD "accountId" integer`);
        await queryRunner.query(`ALTER TABLE "customer" ADD "creditLimit" numeric(14,2)`);
        await queryRunner.query(`ALTER TABLE "supplier_payment" ADD CONSTRAINT "FK_c84de624515109675c865b2e511" FOREIGN KEY ("accountId") REFERENCES "account"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "account_entry" ADD CONSTRAINT "FK_8ad6b41a832d57ab0d3ef123a4b" FOREIGN KEY ("accountId") REFERENCES "account"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "account_entry" ADD CONSTRAINT "FK_cbd014c2feeb7c6ecebcf671d1b" FOREIGN KEY ("createdById") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "account_transfer" ADD CONSTRAINT "FK_c84beb5d7432da99c95edee59db" FOREIGN KEY ("fromAccountId") REFERENCES "account"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "account_transfer" ADD CONSTRAINT "FK_34dab50e3a3cb911dc35a069aad" FOREIGN KEY ("toAccountId") REFERENCES "account"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "account_transfer" ADD CONSTRAINT "FK_d416d84890156c95b61bd92e131" FOREIGN KEY ("createdById") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "expense" ADD CONSTRAINT "FK_297c7dbf17839a73a818bc05e38" FOREIGN KEY ("typeId") REFERENCES "lookup"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "expense" ADD CONSTRAINT "FK_015435528d9ddf9dd6ee01f172d" FOREIGN KEY ("accountId") REFERENCES "account"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "expense" ADD CONSTRAINT "FK_33025f4898ea79cc35a3c6da4ca" FOREIGN KEY ("createdById") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "sales_order" ADD CONSTRAINT "FK_612bd402fcea2b72502a478a76d" FOREIGN KEY ("customerId") REFERENCES "customer"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "sales_order" ADD CONSTRAINT "FK_82729101d32457d2a097b1f39a0" FOREIGN KEY ("sourceId") REFERENCES "lookup"("id") ON DELETE SET NULL ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "sales_order" ADD CONSTRAINT "FK_d1b98b682b156c1d0c4865ee847" FOREIGN KEY ("warehouseId") REFERENCES "warehouse"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "sales_order" ADD CONSTRAINT "FK_43fa356872faa9603fbf3eab5f1" FOREIGN KEY ("zoneId") REFERENCES "delivery_zone"("id") ON DELETE SET NULL ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "sales_order" ADD CONSTRAINT "FK_660f0edd71c5764baf2bd459455" FOREIGN KEY ("courierId") REFERENCES "courier_account"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "sales_order" ADD CONSTRAINT "FK_65d91e3bf7e1b3fa9a4c5a4bff3" FOREIGN KEY ("createdById") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "sales_order_item" ADD CONSTRAINT "FK_8c48a74ca87ff7aa9ec7fe7848f" FOREIGN KEY ("orderId") REFERENCES "sales_order"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "sales_order_item" ADD CONSTRAINT "FK_06c9377093a8c3e35e2efaef9e0" FOREIGN KEY ("variantId") REFERENCES "product_variant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "order_event" ADD CONSTRAINT "FK_c7692d881f326d48552256e4f57" FOREIGN KEY ("orderId") REFERENCES "sales_order"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "order_event" ADD CONSTRAINT "FK_03748d45cb1517ea4156fa8476f" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "customer_payment" ADD CONSTRAINT "FK_34fe3658d6408f9511d5129855a" FOREIGN KEY ("customerId") REFERENCES "customer"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "customer_payment" ADD CONSTRAINT "FK_a5ca5af2cbbd2775b728dc7e2e5" FOREIGN KEY ("orderId") REFERENCES "sales_order"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "customer_payment" ADD CONSTRAINT "FK_4f2d0cdb6a5e7fb3e1c745b592b" FOREIGN KEY ("accountId") REFERENCES "account"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "customer_payment" ADD CONSTRAINT "FK_1bdcfcdafbbab510b247a127d79" FOREIGN KEY ("createdById") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "courier_payout" ADD CONSTRAINT "FK_29d9c8360851d7f1ed977ae3d8b" FOREIGN KEY ("courierId") REFERENCES "courier_account"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "courier_payout" ADD CONSTRAINT "FK_5c7598372779e6e7155181285fe" FOREIGN KEY ("accountId") REFERENCES "account"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "courier_payout" ADD CONSTRAINT "FK_89169d7f40d20d0d070f3c95636" FOREIGN KEY ("createdById") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "courier_payout_item" ADD CONSTRAINT "FK_f679232077ecb9955e45c0a7841" FOREIGN KEY ("payoutId") REFERENCES "courier_payout"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "courier_payout_item" ADD CONSTRAINT "FK_db6185e2086556a218f19bc8087" FOREIGN KEY ("orderId") REFERENCES "sales_order"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);

        // ── data: payment method তালিকা → টাকার account ──
        await queryRunner.query(`
            INSERT INTO account (name, type, "sortOrder", active)
            SELECT l.label,
                   CASE WHEN l.label ILIKE '%cash%' OR l.label LIKE '%ক্যাশ%' OR l.label LIKE '%নগদ টাকা%' THEN 'cash'
                        WHEN l.label ~* '(bkash|nagad|rocket|upay)' OR l.label ~ '(বিকাশ|নগদ|রকেট)' THEN 'mobile'
                        WHEN l.label ~* '(bank|ব্যাংক)' THEN 'bank' ELSE 'other' END,
                   l."sortOrder", l.active
            FROM lookup l WHERE l.type = 'payment_method'
            ON CONFLICT (name) DO NOTHING`);
        const [{ n }] = await queryRunner.query(`SELECT COUNT(*)::int AS n FROM account`);
        if (!n) await queryRunner.query(`INSERT INTO account (name, type, "sortOrder") VALUES ('Cash', 'cash', 0), ('bKash', 'mobile', 1), ('Nagad', 'mobile', 2), ('Bank', 'bank', 3)`);
        await queryRunner.query(`UPDATE account SET "isDefault" = true WHERE id = (SELECT id FROM account ORDER BY (type = 'cash') DESC, "sortOrder", id LIMIT 1)`);
        // পুরনো supplier payment → একই নামের account (method না থাকলে default)
        await queryRunner.query(`
            UPDATE supplier_payment p SET "accountId" = COALESCE(
              (SELECT a.id FROM account a JOIN lookup l ON l.label = a.name WHERE l.id = p."methodId"),
              (SELECT id FROM account WHERE "isDefault" LIMIT 1))`);
        // তাদের টাকার ledger: payment-এ −, বাতিল হয়ে থাকলে উল্টো সারি
        await queryRunner.query(`
            INSERT INTO account_entry (date, "accountId", kind, amount, "refType", "refId", "refCode", note, "createdById")
            SELECT p.date, p."accountId", 'supplier_payment', -p.amount, 'supplier_payment', p.id, p.code, s.name, p."createdById"
            FROM supplier_payment p JOIN supplier s ON s.id = p."supplierId"`);
        await queryRunner.query(`
            INSERT INTO account_entry (date, "accountId", kind, amount, "refType", "refId", "refCode", note, "createdById")
            SELECT (p."voidedAt" AT TIME ZONE 'Asia/Dhaka')::date, p."accountId", 'supplier_payment', p.amount, 'supplier_payment', p.id, p.code, 'বাতিল', p."createdById"
            FROM supplier_payment p WHERE p."voidedAt" IS NOT NULL`);
        await queryRunner.query(`ALTER TABLE "supplier_payment" ALTER COLUMN "accountId" SET NOT NULL`);
        // Delivery এলাকা (settings থেকে বদলানো যাবে)
        await queryRunner.query(`INSERT INTO delivery_zone (name, charge, "baseWeightGrams", "extraPerKg", "sortOrder", "isDefault") VALUES
            ('ঢাকার ভেতরে', 70, 1000, 20, 0, true), ('ঢাকার আশেপাশে', 100, 1000, 20, 1, false), ('ঢাকার বাইরে', 130, 1000, 20, 2, false)`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "supplier_payment" ALTER COLUMN "accountId" DROP NOT NULL`);
        await queryRunner.query(`ALTER TABLE "courier_payout_item" DROP CONSTRAINT "FK_db6185e2086556a218f19bc8087"`);
        await queryRunner.query(`ALTER TABLE "courier_payout_item" DROP CONSTRAINT "FK_f679232077ecb9955e45c0a7841"`);
        await queryRunner.query(`ALTER TABLE "courier_payout" DROP CONSTRAINT "FK_89169d7f40d20d0d070f3c95636"`);
        await queryRunner.query(`ALTER TABLE "courier_payout" DROP CONSTRAINT "FK_5c7598372779e6e7155181285fe"`);
        await queryRunner.query(`ALTER TABLE "courier_payout" DROP CONSTRAINT "FK_29d9c8360851d7f1ed977ae3d8b"`);
        await queryRunner.query(`ALTER TABLE "customer_payment" DROP CONSTRAINT "FK_1bdcfcdafbbab510b247a127d79"`);
        await queryRunner.query(`ALTER TABLE "customer_payment" DROP CONSTRAINT "FK_4f2d0cdb6a5e7fb3e1c745b592b"`);
        await queryRunner.query(`ALTER TABLE "customer_payment" DROP CONSTRAINT "FK_a5ca5af2cbbd2775b728dc7e2e5"`);
        await queryRunner.query(`ALTER TABLE "customer_payment" DROP CONSTRAINT "FK_34fe3658d6408f9511d5129855a"`);
        await queryRunner.query(`ALTER TABLE "order_event" DROP CONSTRAINT "FK_03748d45cb1517ea4156fa8476f"`);
        await queryRunner.query(`ALTER TABLE "order_event" DROP CONSTRAINT "FK_c7692d881f326d48552256e4f57"`);
        await queryRunner.query(`ALTER TABLE "sales_order_item" DROP CONSTRAINT "FK_06c9377093a8c3e35e2efaef9e0"`);
        await queryRunner.query(`ALTER TABLE "sales_order_item" DROP CONSTRAINT "FK_8c48a74ca87ff7aa9ec7fe7848f"`);
        await queryRunner.query(`ALTER TABLE "sales_order" DROP CONSTRAINT "FK_65d91e3bf7e1b3fa9a4c5a4bff3"`);
        await queryRunner.query(`ALTER TABLE "sales_order" DROP CONSTRAINT "FK_660f0edd71c5764baf2bd459455"`);
        await queryRunner.query(`ALTER TABLE "sales_order" DROP CONSTRAINT "FK_43fa356872faa9603fbf3eab5f1"`);
        await queryRunner.query(`ALTER TABLE "sales_order" DROP CONSTRAINT "FK_d1b98b682b156c1d0c4865ee847"`);
        await queryRunner.query(`ALTER TABLE "sales_order" DROP CONSTRAINT "FK_82729101d32457d2a097b1f39a0"`);
        await queryRunner.query(`ALTER TABLE "sales_order" DROP CONSTRAINT "FK_612bd402fcea2b72502a478a76d"`);
        await queryRunner.query(`ALTER TABLE "expense" DROP CONSTRAINT "FK_33025f4898ea79cc35a3c6da4ca"`);
        await queryRunner.query(`ALTER TABLE "expense" DROP CONSTRAINT "FK_015435528d9ddf9dd6ee01f172d"`);
        await queryRunner.query(`ALTER TABLE "expense" DROP CONSTRAINT "FK_297c7dbf17839a73a818bc05e38"`);
        await queryRunner.query(`ALTER TABLE "account_transfer" DROP CONSTRAINT "FK_d416d84890156c95b61bd92e131"`);
        await queryRunner.query(`ALTER TABLE "account_transfer" DROP CONSTRAINT "FK_34dab50e3a3cb911dc35a069aad"`);
        await queryRunner.query(`ALTER TABLE "account_transfer" DROP CONSTRAINT "FK_c84beb5d7432da99c95edee59db"`);
        await queryRunner.query(`ALTER TABLE "account_entry" DROP CONSTRAINT "FK_cbd014c2feeb7c6ecebcf671d1b"`);
        await queryRunner.query(`ALTER TABLE "account_entry" DROP CONSTRAINT "FK_8ad6b41a832d57ab0d3ef123a4b"`);
        await queryRunner.query(`ALTER TABLE "supplier_payment" DROP CONSTRAINT "FK_c84de624515109675c865b2e511"`);
        await queryRunner.query(`ALTER TABLE "customer" DROP COLUMN "creditLimit"`);
        await queryRunner.query(`ALTER TABLE "supplier_payment" DROP COLUMN "accountId"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_db6185e2086556a218f19bc808"`);
        await queryRunner.query(`DROP TABLE "courier_payout_item"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_f2b36b49522ba60428ce707556"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_2b96aecce561af62881f04243c"`);
        await queryRunner.query(`DROP TABLE "courier_payout"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_03f4c7d120f98f8256ecd4ba36"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_ad1087825f54551d78b866c175"`);
        await queryRunner.query(`DROP TABLE "customer_payment"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_c7692d881f326d48552256e4f5"`);
        await queryRunner.query(`DROP TABLE "order_event"`);
        await queryRunner.query(`DROP TABLE "sales_order_item"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_0dfa600333d56cec6d50046d0d"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_5a70589370c1d2115575caca19"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_ed80ea569fd56058027f90bfaa"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_b666832df588e5f281456313e9"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_aca0795b6fb71eda91b0d8bb38"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_6ecdb0650f50a4c0102453f9bf"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_ff1c52af574cd2a0318b650e68"`);
        await queryRunner.query(`DROP TABLE "sales_order"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_e9ff4f51a901155f1db80f75bf"`);
        await queryRunner.query(`DROP TABLE "delivery_zone"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_74afce11886f545980dde124d5"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_f565045df520fa78c0509ef9ab"`);
        await queryRunner.query(`DROP TABLE "expense"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_a7bfd67262c7d47a65ebe7897f"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_9dbd88496e3f4a3da6360aab14"`);
        await queryRunner.query(`DROP TABLE "account_transfer"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_03598b439cc5059bcf9b3350f2"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_0985a1ab19c31c936633b73f7c"`);
        await queryRunner.query(`DROP TABLE "account_entry"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_414d4052f22837655ff312168c"`);
        await queryRunner.query(`DROP TABLE "account"`);
    }

}
