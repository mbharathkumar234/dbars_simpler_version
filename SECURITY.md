# DBARS security policy

This policy covers the commuter site, staff dashboards, API, data processing and deployment. Review the exact deployed revision before assuming branch controls are live.

## Report privately

Use the repository Security tab and **Report a vulnerability** if enabled. Otherwise contact the owner through an established private channel. Do not post secrets, passenger details, coordinates, tokens or account identifiers in public issues. Include the affected version, expected permission boundary, observed impact, and a minimal description using synthetic data. The maintainer should acknowledge receipt, restrict access to evidence, assess impact, coordinate remediation and communicate a verified release.

## Testing boundaries

Use an isolated database, a synthetic mailbox, signed test identities and simulated coordinates. Do not probe public services, send unsolicited emails or submit real votes. Review [trust boundaries](THREAT-MODEL.md), [test evidence and open risks](SECURITY_AUDIT_REPORT.md) and [deployment gates](DEPLOYMENT_SECURITY.md).

## Incident response

1. Limit the affected route or suspend the affected account. Preserve timestamps and redacted event IDs. Keep copies of evidence under restricted access.
2. Revoke exposed provider keys at the issuer, replace them in server settings and redeploy. Rotate the signing key across all instances for widespread token exposure. This signs users out. Increment the affected account session version for targeted revocation.
3. Validate account access and vote integrity against the last known good snapshot. Never silently discard votes. Consult the responsible data owner about notification duties.
4. Record scope, fixes, verification and follow-up actions. Review previous Git history if credentials were ever committed.

Never put MongoDB, signing, Brevo or webhook secrets in frontend variables, images, URLs, test fixtures, build output or workflow logs. Treat browser-stored tokens as sensitive and untrusted inputs. Restrict read access and lifetime of backups and logs.

## Android package warnings

Cancel blocked installations. Keep Play Protect enabled and report the device, Android version, browser version and exact steps privately. Redact account details from screenshots. DBARS distributes a website and has no first-party Android package. See the [PWA security review](PWA_SECURITY_AUDIT.md).
