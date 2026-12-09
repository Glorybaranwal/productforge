# ProductForge AI — interactive demo

A single self-contained page: no build step, no backend, no database, no network calls.
All state is in-memory JavaScript. Fonts are embedded, so it renders identically offline.

Deploy from inside this folder:

    npx vercel deploy --prod

Vercel will treat this folder as the project root and serve `index.html` statically.
