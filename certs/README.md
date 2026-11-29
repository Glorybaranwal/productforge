# Database CA certificate

`supabase-prod-ca.crt` is **not** in the repository: download it once from

> Supabase dashboard → your project → Settings → Database → SSL Configuration → Download certificate

and save it here as `supabase-prod-ca.crt`.

Supabase signs database certificates with its own CA rather than a publicly trusted one, so the
system trust store cannot check them. Without this file the app and the `db:*` scripts refuse to
connect rather than fall back to an unverified connection (PF-067).

On a host with no file to ship to, put the PEM in `DATABASE_CA_CERT` instead, or point
`DATABASE_CA_CERT_FILE` at wherever it lives.

The certificate is public — it is a CA certificate, not a secret — but it is left out of git so
nobody mistakes a stale copy for the live one.
