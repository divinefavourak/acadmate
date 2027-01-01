# Windows app

`server/` runs on the school's main PC. Student PCs reach it over the school network, with no internet.

    npm test        # Node 24 or later, nothing to install
    npm start       # build apps/ui first, then open http://localhost:4700/staff
    npm run load    # 100 students sitting one exam

- `db.ts`: one SQLite file, using the SQLite built into Node.
- `school.ts`: staff, classes, students, exams and results. Every rule is here, not in the routes.
- `screens.ts`: serves the built screens from `apps/ui`.
- `main.ts`: starts it all.
- `http.ts`: the routes. Student PCs ask for news every 2 seconds, which copes with bad networks better than a held-open connection.
