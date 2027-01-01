# Screens

React screens for the school apps. The main PC serves the build to every PC in the room: students at `/`, staff at `/staff`.

    npm ci
    npm test
    npm run build

- Student PCs may be old, so keep to what Chrome 87 can run, with plain colours.
- The room uses plain HTTP with no internet: no `crypto.randomUUID`, and no fonts or scripts from outside.
- Maths, tables and passages are drawn by the website's own `MathText` and `lib/passage.ts`, so a question looks the same in both.
- `student/answers.ts` keeps every answer the main PC hasn't confirmed, and sends it again.
