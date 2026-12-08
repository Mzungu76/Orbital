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
