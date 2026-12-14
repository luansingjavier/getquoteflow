import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { detectImageType, MAX_LOGO_BYTES } from "@/lib/domain/image";
import { logoPublicUrl } from "@/lib/services/logo";
import {
  addMember, listMembers, removeLogo, removeMember, setMemberRole, updateOrganizationProfile, updateQuoteSettings, uploadLogo,
} from "@/lib/services/settings";
import { createCustomer } from "@/lib/services/customers";
import { organizationProfileSchema, quoteSettingsSchema } from "@/lib/validation/organization";
import { customerSchema } from "@/lib/validation/customer";
import { admin, cleanupTenants, contextFor, createLooseUser, createTenant, validCustomer, type TestTenant } from "./helpers";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46]);
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 4, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
const HTML = new TextEncoder().encode("<!doctype html><script>alert(1)</script>");

const profile = (overrides = {}) =>
  organizationProfileSchema.parse({
    name: "Alpha Roofing Ltd", email: "Office@Alpha.test", phone: "555-0100", addressLine1: "1 Main St", addressLine2: "",
    city: "Austin", region: "TX", postalCode: "78701", country: "US", currency: "USD", defaultTaxRate: "8.25", ...overrides,
  });
const quoteSettings = (overrides = {}) =>
  quoteSettingsSchema.parse({
    quotePrefix: "EST-", nextQuoteNumber: "500", defaultValidityDays: "14", defaultTerms: "50% deposit.",
    remindersEnabled: true, reminderDays: "7, 3", ...overrides,
  });

let a: TestTenant;
let b: TestTenant;
let member: Awaited<ReturnType<typeof createLooseUser>>;
let memberCtx: Awaited<ReturnType<typeof contextFor>>;

const org = async (id: string) => (await admin.from("organizations").select("*").eq("id", id).single()).data!;

beforeAll(async () => {
  [a, b, member] = await Promise.all([createTenant("Alpha Roofing"), createTenant("Bravo Plumbing"), createLooseUser("Morgan Member")]);
});
afterAll(async () => {
  for (const t of [a, b]) {
    const { data } = await admin.storage.from("logos").list(t.orgId);
    if (data?.length) await admin.storage.from("logos").remove(data.map((f) => `${t.orgId}/${f.name}`));
  }
  await cleanupTenants();
});

describe("detectImageType", () => {
  it("recognises PNG, JPEG and WebP by content", () => {
    expect(detectImageType(PNG)?.mime).toBe("image/png");
    expect(detectImageType(JPEG)?.mime).toBe("image/jpeg");
    expect(detectImageType(WEBP)?.mime).toBe("image/webp");
  });
  it("rejects SVG, HTML, empty and truncated input", () => {
    for (const bytes of [SVG, HTML, new Uint8Array(), PNG.slice(0, 4), new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x41, 0x56, 0x49, 0x20])]) {
      expect(detectImageType(bytes)).toBeNull();
    }
  });
});

describe("team management", () => {
  it("the owner adds an existing user; they become a member with access", async () => {
    expect(await addMember(a.ctx, "nobody-here@test.quoteflow.local", "member")).toBe("user_not_found");
    expect(await addMember(a.ctx, member.email.toUpperCase(), "member")).toBe("added");
    expect(await addMember(a.ctx, member.email, "member")).toBe("already_member");
    memberCtx = await contextFor(member, a, "member");

    const members = await listMembers(a.ctx);
    expect(members.map((m) => [m.email, m.role])).toEqual([[a.email, "owner"], [member.email, "member"]]);
    // The member sees the same team and can work with customers.
    expect((await listMembers(memberCtx)).length).toBe(2);
    await expect(createCustomer(memberCtx, customerSchema.parse(validCustomer))).resolves.toBeTruthy();
  });

  it("a user who already has a workspace cannot be added to another", async () => {
    expect(await addMember(a.ctx, b.email, "member")).toBe("already_member");
  });

  it("a member cannot change settings, the team, or the logo", async () => {
    const before = await org(a.orgId);
    expect(await updateOrganizationProfile(memberCtx, profile({ name: "Hacked" }))).toBe(false);
    expect(await updateQuoteSettings(memberCtx, quoteSettings({ quotePrefix: "HACK-" }))).toBe(false);
    expect(await uploadLogo(memberCtx, PNG)).toBe("forbidden");
    expect(await addMember(memberCtx, b.email, "admin")).toBe("forbidden");

    const self = (await listMembers(a.ctx)).find((m) => m.userId === member.userId)!;
    const owner = (await listMembers(a.ctx)).find((m) => m.role === "owner")!;
    expect(await setMemberRole(memberCtx, self.membershipId, "admin")).toBe("not_allowed");
    expect(await removeMember(memberCtx, owner.membershipId)).toBe("not_allowed");
    // Direct attempt to self-promote to owner through the Data API.
    const direct = await member.client.from("memberships").update({ role: "owner" }).eq("id", self.membershipId).select("id");
    expect(direct.data ?? []).toEqual([]);

    expect(await org(a.orgId)).toEqual(before);
    expect((await listMembers(a.ctx)).map((m) => m.role)).toEqual(["owner", "member"]);
  });

  it("the owner promotes to admin; an admin can change settings but not the team", async () => {
    const m = (await listMembers(a.ctx)).find((x) => x.userId === member.userId)!;
    expect(await setMemberRole(a.ctx, m.membershipId, "admin")).toBe("ok");
    const adminCtx = await contextFor(member, a, "admin");

    expect(await updateQuoteSettings(adminCtx, quoteSettings())).toBe(true);
    expect(await org(a.orgId)).toMatchObject({ quote_prefix: "EST-", next_quote_number: 500, default_validity_days: 14, reminder_days: [3, 7] });

    const owner = (await listMembers(a.ctx)).find((x) => x.role === "owner")!;
    expect(await removeMember(adminCtx, owner.membershipId)).toBe("not_allowed");
    expect(await setMemberRole(adminCtx, owner.membershipId, "member")).toBe("not_allowed");
  });

  it("the last owner cannot be removed or demoted", async () => {
    const owner = (await listMembers(a.ctx)).find((x) => x.role === "owner")!;
    expect(await removeMember(a.ctx, owner.membershipId)).toBe("last_owner");
    expect(await setMemberRole(a.ctx, owner.membershipId, "member")).toBe("last_owner");
  });

  it("an owner cannot touch another organization's members", async () => {
    const m = (await listMembers(a.ctx)).find((x) => x.userId === member.userId)!;
    expect(await removeMember(b.ctx, m.membershipId)).toBe("not_allowed");
    expect(await setMemberRole(b.ctx, m.membershipId, "member")).toBe("not_allowed");
    expect((await listMembers(b.ctx)).map((x) => x.email)).toEqual([b.email]);
  });

  it("a removed member loses all access immediately", async () => {
    const m = (await listMembers(a.ctx)).find((x) => x.userId === member.userId)!;
    expect(await removeMember(a.ctx, m.membershipId)).toBe("ok");
    expect((await listMembers(a.ctx)).map((x) => x.email)).toEqual([a.email]);

    const customers = await member.client.from("customers").select("id").eq("organization_id", a.orgId);
    expect(customers.data).toEqual([]);
    const orgs = await member.client.from("organizations").select("id");
    expect(orgs.data).toEqual([]);
    expect(await updateQuoteSettings(await contextFor(member, a, "admin"), quoteSettings({ quotePrefix: "X-" }))).toBe(false);
  });
});

describe("organization settings", () => {
  it("the owner updates the business profile (normalised)", async () => {
    expect(await updateOrganizationProfile(a.ctx, profile())).toBe(true);
    expect(await org(a.orgId)).toMatchObject({ name: "Alpha Roofing Ltd", email: "office@alpha.test", city: "Austin", default_tax_rate: 8.25 });
  });

  it("an owner cannot update another organization", async () => {
    const before = await org(b.orgId);
    const crossCtx = { ...a.ctx, organization: before };
    expect(await updateOrganizationProfile(crossCtx, profile({ name: "Hacked" }))).toBe(false);
    expect(await updateQuoteSettings(crossCtx, quoteSettings())).toBe(false);
    expect(await org(b.orgId)).toEqual(before);
  });

  it("validation rejects bad settings before they reach the database", () => {
    const bad = (o: object) => quoteSettingsSchema.safeParse({ ...{ quotePrefix: "Q-", nextQuoteNumber: "1", defaultValidityDays: "30", defaultTerms: "", remindersEnabled: true, reminderDays: "3" }, ...o }).success;
    expect(bad({})).toBe(true);
    expect(bad({ nextQuoteNumber: "0" })).toBe(false);
    expect(bad({ nextQuoteNumber: "1.5" })).toBe(false);
    expect(bad({ defaultValidityDays: "400" })).toBe(false);
    expect(bad({ quotePrefix: "<b>" })).toBe(false);
    expect(bad({ reminderDays: "3, 3" })).toBe(false);
    expect(bad({ reminderDays: "0" })).toBe(false);
    expect(bad({ reminderDays: "1,2,3,4,5,6" })).toBe(false);
    expect(bad({ reminderDays: "" })).toBe(true);
    expect(organizationProfileSchema.safeParse({ ...profile(), defaultTaxRate: "101" }).success).toBe(false);
    expect(organizationProfileSchema.safeParse({ ...profile(), currency: "XXX" }).success).toBe(false);
  });
});

describe("logo upload", () => {
  it("stores a valid image under the organization's folder and serves it publicly", async () => {
    expect(await uploadLogo(a.ctx, PNG)).toBe("ok");
    const path = (await org(a.orgId)).logo_path!;
    expect(path).toMatch(new RegExp(`^${a.orgId}/logo-[0-9a-f-]{36}\\.png$`));
    const response = await fetch(logoPublicUrl(path)!);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
  });

  it("replacing the logo deletes the old file", async () => {
    const old = (await org(a.orgId)).logo_path!;
    const ctx = { ...a.ctx, organization: await org(a.orgId) };
    expect(await uploadLogo(ctx, JPEG)).toBe("ok");
    const current = (await org(a.orgId)).logo_path!;
    expect(current).toMatch(/\.jpg$/);
    const files = (await admin.storage.from("logos").list(a.orgId)).data!.map((f) => `${a.orgId}/${f.name}`);
    expect(files).toEqual([current]);
    expect(files).not.toContain(old);
  });

  it("rejects non-images, SVG and oversized files, whatever they claim to be", async () => {
    const before = (await org(a.orgId)).logo_path;
    expect(await uploadLogo(a.ctx, SVG)).toBe("unsupported_type");
    expect(await uploadLogo(a.ctx, HTML)).toBe("unsupported_type");
    expect(await uploadLogo(a.ctx, new Uint8Array())).toBe("too_large");
    const big = new Uint8Array(MAX_LOGO_BYTES + 1);
    big.set(PNG);
    expect(await uploadLogo(a.ctx, big)).toBe("too_large");
    expect((await org(a.orgId)).logo_path).toBe(before);
  });

  it("storage refuses writes into another organization's folder", async () => {
    const upload = await a.client.storage.from("logos").upload(`${b.orgId}/logo-evil.png`, PNG, { contentType: "image/png" });
    expect(upload.error).not.toBeNull();
    const html = await a.client.storage.from("logos").upload(`${a.orgId}/page.html`, HTML, { contentType: "text/html" });
    expect(html.error).not.toBeNull();
    expect((await admin.storage.from("logos").list(b.orgId)).data).toEqual([]);
  });

  it("an organization cannot point its logo at another organization's file", async () => {
    const theirs = (await org(a.orgId)).logo_path!;
    const result = await b.client.from("organizations").update({ logo_path: theirs }).eq("id", b.orgId).select("id");
    expect(result.error).not.toBeNull();
    expect((await org(b.orgId)).logo_path).toBeNull();
  });

  it("removing the logo clears it and deletes the file", async () => {
    const ctx = { ...a.ctx, organization: await org(a.orgId) };
    expect(await removeLogo(ctx)).toBe(true);
    expect((await org(a.orgId)).logo_path).toBeNull();
    expect((await admin.storage.from("logos").list(a.orgId)).data).toEqual([]);
  });
});
