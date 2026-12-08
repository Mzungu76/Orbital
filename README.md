# Orbit

Gioco arcade nel sistema solare. Vite + TypeScript, installabile come PWA (telefono e PC, funziona offline).

```bash
npm install
npm run dev       # sviluppo
npm run build     # build di produzione in dist/
npm run preview   # prova la build (service worker attivo)
```

La PWA richiede HTTPS (o localhost). Su Android: menu del browser → "Installa app". Su iOS Safari: Condividi → "Aggiungi a Home".

Build autonoma per revisione: `npm run build:single` → `dist-single/index.html` (un solo file, senza service worker).


`src/main.ts` è il codice originale, ancora con `@ts-nocheck`: va diviso in moduli e tipizzato gradualmente.

Versus Mode: l'avversario è una seconda istanza del gioco (iframe con `?bot=1`) guidata da un pilota automatico in `src/main.ts` (`pilot`, `botEval`). Usa il motore e la grafica ufficiali e solo le azioni del giocatore (cambia anello, inverti), senza upgrade, salvataggi né audio.

## Partite online (Versus) su Cloudflare Workers

Il Worker (`worker/index.ts`, config in `wrangler.jsonc`) serve il gioco (cartella `dist`) e gestisce le partite online:

- `/ws/queue` — coda di matchmaking (Durable Object `Lobby`): abbina due giocatori con la stessa puntata.
- `/ws/room/<id>` — stanza (Durable Object `Room`): inoltra livello/avanzamento/morte tra i due avversari e fa controlli leggeri (formato, frequenza, livello plausibile per il tempo trascorso).
- Se dopo 7 secondi nessuno e' in coda, il gioco usa il bot come avversario. Aperto da `file://` (build singola) usa sempre il bot.

Comandi:

```bash
npm run dev:worker   # build + server locale (http://127.0.0.1:8787)
npm run deploy       # build + deploy su Cloudflare
npm run check:worker # controllo dei tipi del Worker
```

Per il deploy automatico da GitHub (Workers Builds): build command `npm run build`, deploy command `npx wrangler deploy`.
