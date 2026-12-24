# Settled product decisions

- **Current navigation position:** Busca keeps the destination the person came from. A direct load selects Hoje. Upgrade selects Perfil.
- **Progresso gap repair:** Use optional `RepairableGapDates` for one atomic `POST /api/gamification/streak/repair-gap` action. When absent or null, use the server-owned single-day `RepairDate` offer.
- **Notification text contrast:** The body and the metadata of a notice row use `--fg-2` on both platforms. The name of the target stands in the same small line as the metadata.
- **Entrar lockout recovery:** After three failed attempts, verification locks for 15 minutes. A new code is required after the lock. The referral banner stays on both steps. The offline notice asks for reconnection and retry. No offline request queue exists.
- **Generic error reassurance:** Generic boundaries cannot promise rollback. Both locales show the circumstance, retry, and sign-out-and-back-in instruction. Show a reference only when the API supplies a request ID.
