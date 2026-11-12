# Security

## Reporting a vulnerability

Report it privately through [GitHub security advisories](https://github.com/s0vers/provenfit/security/advisories/new). Please do not open a public issue. You will get a reply within a week.

## What Provenfit assumes

Provenfit has no accounts. Anyone who can reach it can read your resume, your facts, and your applications, and can spend your AI provider credit. The Docker setup therefore listens on `127.0.0.1` only. If you expose it to a network, put it behind your own authentication, such as a reverse proxy with login.

Your API key stays in `.env` on your machine and is sent only to the provider it belongs to.
