import { MigrationInterface, QueryRunner } from "typeorm";

export class Phase4Courier1796815397472 implements MigrationInterface {
    name = 'Phase4Courier1796815397472'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "courier_event" ("id" SERIAL NOT NULL, "source" character varying NOT NULL, "consignmentId" character varying, "rawStatus" character varying, "status" character varying, "message" text, "codAmount" numeric(14,2), "charge" numeric(14,2), "action" character varying, "error" text, "payload" jsonb, "dedupeKey" character varying NOT NULL, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "orderId" integer, "courierId" integer NOT NULL, CONSTRAINT "PK_fa228c434ed8a907e8720a64c78" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_a64d0dc74324abb2939ba655b0" ON "courier_event"  ("orderId") `);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_ef6528adedffe35b6f8b2b208d" ON "courier_event"  ("dedupeKey") `);
        await queryRunner.query(`CREATE TABLE "sms_log" ("id" SERIAL NOT NULL, "phone" character varying NOT NULL, "message" text NOT NULL, "event" character varying NOT NULL, "status" character varying NOT NULL, "provider" character varying NOT NULL, "parts" integer NOT NULL DEFAULT '1', "error" text, "response" text, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "orderId" integer, "createdById" integer, CONSTRAINT "PK_8554ae1be4b0fb14d36cb190b61" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_ecdd3f2cde753f9f1a7ad8158a" ON "sms_log"  ("orderId") `);
        await queryRunner.query(`CREATE INDEX "IDX_676d25e988d539c4fa0ccadb81" ON "sms_log"  ("phone") `);
        await queryRunner.query(`CREATE INDEX "IDX_8be2b89db44f69cbafcf4eac66" ON "sms_log"  ("event") `);
        await queryRunner.query(`CREATE INDEX "IDX_a5f710272dbe4b8251aebfeb65" ON "sms_log"  ("status") `);
        await queryRunner.query(`CREATE INDEX "IDX_83cbfe220a8aed794a7e406804" ON "sms_log"  ("createdAt") `);
        await queryRunner.query(`ALTER TABLE "courier_account" ADD "options" jsonb NOT NULL DEFAULT '{}'`);
        await queryRunner.query(`ALTER TABLE "courier_account" ADD "webhookToken" character varying(64)`);
        await queryRunner.query(`ALTER TABLE "courier_account" ADD "lastSyncAt" TIMESTAMP WITH TIME ZONE`);
        await queryRunner.query(`ALTER TABLE "customer" ADD "courierAreas" jsonb NOT NULL DEFAULT '{}'`);
        await queryRunner.query(`ALTER TABLE "sales_order" ADD "consignmentId" character varying`);
        await queryRunner.query(`ALTER TABLE "sales_order" ADD "courierStatus" character varying`);
        await queryRunner.query(`ALTER TABLE "sales_order" ADD "courierMessage" text`);
        await queryRunner.query(`ALTER TABLE "sales_order" ADD "courierStatusAt" TIMESTAMP WITH TIME ZONE`);
        await queryRunner.query(`ALTER TABLE "sales_order" ADD "courierMeta" jsonb`);
        await queryRunner.query(`ALTER TABLE "sales_order" ADD "courierAlert" text`);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_5abc8880cd63ce9757b0a6823b" ON "courier_account"  ("webhookToken") `);
        await queryRunner.query(`CREATE INDEX "IDX_e293d179aa55ae3a411c66714c" ON "sales_order"  ("consignmentId") `);
        await queryRunner.query(`ALTER TABLE "courier_event" ADD CONSTRAINT "FK_a64d0dc74324abb2939ba655b0e" FOREIGN KEY ("orderId") REFERENCES "sales_order"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "courier_event" ADD CONSTRAINT "FK_371b58b6330a34d8ba880634d4e" FOREIGN KEY ("courierId") REFERENCES "courier_account"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "sms_log" ADD CONSTRAINT "FK_ecdd3f2cde753f9f1a7ad8158a2" FOREIGN KEY ("orderId") REFERENCES "sales_order"("id") ON DELETE SET NULL ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "sms_log" ADD CONSTRAINT "FK_a2965f32a07942c987e90ee1fcb" FOREIGN KEY ("createdById") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE NO ACTION`);
        // পুরনো courier account-এর webhook-এর গোপন token
        await queryRunner.query(`UPDATE "courier_account" SET "webhookToken" = replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '') WHERE "webhookToken" IS NULL`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "sms_log" DROP CONSTRAINT "FK_a2965f32a07942c987e90ee1fcb"`);
        await queryRunner.query(`ALTER TABLE "sms_log" DROP CONSTRAINT "FK_ecdd3f2cde753f9f1a7ad8158a2"`);
        await queryRunner.query(`ALTER TABLE "courier_event" DROP CONSTRAINT "FK_371b58b6330a34d8ba880634d4e"`);
        await queryRunner.query(`ALTER TABLE "courier_event" DROP CONSTRAINT "FK_a64d0dc74324abb2939ba655b0e"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_e293d179aa55ae3a411c66714c"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_5abc8880cd63ce9757b0a6823b"`);
        await queryRunner.query(`ALTER TABLE "sales_order" DROP COLUMN "courierAlert"`);
        await queryRunner.query(`ALTER TABLE "sales_order" DROP COLUMN "courierMeta"`);
        await queryRunner.query(`ALTER TABLE "sales_order" DROP COLUMN "courierStatusAt"`);
        await queryRunner.query(`ALTER TABLE "sales_order" DROP COLUMN "courierMessage"`);
        await queryRunner.query(`ALTER TABLE "sales_order" DROP COLUMN "courierStatus"`);
        await queryRunner.query(`ALTER TABLE "sales_order" DROP COLUMN "consignmentId"`);
        await queryRunner.query(`ALTER TABLE "customer" DROP COLUMN "courierAreas"`);
        await queryRunner.query(`ALTER TABLE "courier_account" DROP COLUMN "lastSyncAt"`);
        await queryRunner.query(`ALTER TABLE "courier_account" DROP COLUMN "webhookToken"`);
        await queryRunner.query(`ALTER TABLE "courier_account" DROP COLUMN "options"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_83cbfe220a8aed794a7e406804"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_a5f710272dbe4b8251aebfeb65"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_8be2b89db44f69cbafcf4eac66"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_676d25e988d539c4fa0ccadb81"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_ecdd3f2cde753f9f1a7ad8158a"`);
        await queryRunner.query(`DROP TABLE "sms_log"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_ef6528adedffe35b6f8b2b208d"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_a64d0dc74324abb2939ba655b0"`);
        await queryRunner.query(`DROP TABLE "courier_event"`);
    }

}
