import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { resetCaCache, sslFor } from "@/src/db/ssl.mjs";

const PEM = "-----BEGIN CERTIFICATE-----\nc3VwYWJhc2U=\n-----END CERTIFICATE-----\n";
const REMOTE = "postgresql://u:p@aws-0-ap-south-1.pooler.supabase.com:6543/postgres";

describe("sslFor", () => {
  beforeEach(() => {
    delete process.env.DATABASE_CA_CERT_FILE;
    process.env.DATABASE_CA_CERT = PEM;
    resetCaCache();
  });
  afterEach(() => {
    delete process.env.DATABASE_CA_CERT;
    delete process.env.DATABASE_CA_CERT_FILE;
    resetCaCache();
  });

  it("checks the certificate and the hostname on a hosted database", () => {
    expect(sslFor(REMOTE)).toEqual({
      ca: PEM,
      rejectUnauthorized: true,
      servername: "aws-0-ap-south-1.pooler.supabase.com",
    });
  });

  it("leaves a database on this machine unencrypted", () => {
    expect(sslFor("postgresql://postgres:postgres@127.0.0.1:54322/postgres")).toBe(false);
    expect(sslFor("postgresql://postgres:postgres@localhost:54322/postgres")).toBe(false);
  });

  it("lets an sslmode in the URL decide", () => {
    expect(
      sslFor("postgresql://u:p@db.example.co:5432/postgres?sslmode=verify-full"),
    ).toBeUndefined();
  });

  it("still verifies when the URL can't be parsed", () => {
    expect(sslFor("not a url")).toEqual({ ca: PEM, rejectUnauthorized: true });
  });

  it("refuses to connect at all rather than skip the check, and says where to get the CA", () => {
    delete process.env.DATABASE_CA_CERT;
    // Point the file at nothing, rather than letting the lookup fall through to DEFAULT_CA_FILE:
    // that path holds the developer's own saved CA on any machine set up per PF-067, so leaving it
    // to the fallback makes this case pass only where the repo has NOT been set up -- CI, where
    // certs/*.crt is gitignored. It was failing locally for exactly that reason.
    process.env.DATABASE_CA_CERT_FILE = join(
      mkdtempSync(join(tmpdir(), "pf-no-ca-")),
      "absent.crt",
    );
    resetCaCache();
    expect(() => sslFor(REMOTE)).toThrow(/SSL Configuration/);
    // A database on this machine has no certificate to check, so it is unaffected.
    expect(sslFor("postgresql://postgres:postgres@localhost:54322/postgres")).toBe(false);
  });

  it("reads the CA from a file, and unescapes one passed inline", () => {
    const file = join(mkdtempSync(join(tmpdir(), "pf-ca-")), "ca.crt");
    writeFileSync(file, PEM);
    delete process.env.DATABASE_CA_CERT;
    process.env.DATABASE_CA_CERT_FILE = file;
    resetCaCache();
    expect(sslFor(REMOTE)).toMatchObject({ ca: PEM });

    // A deploy host that only takes single-line env vars (Vercel) carries the PEM with \n escapes.
    process.env.DATABASE_CA_CERT = PEM.replaceAll("\n", "\\n");
    resetCaCache();
    expect(sslFor(REMOTE)).toMatchObject({ ca: PEM });
  });
});
