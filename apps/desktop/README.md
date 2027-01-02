# Windows app

One installer for both jobs. On first opening, a PC becomes the school's **main computer** or a **student computer**. Student PCs reach the main PC over the school network, with no internet.

    npm ci --ignore-scripts
    npm test
    npm run load        # 100 students sitting one exam
    npm run dev         # the server alone, without a licence; build apps/ui first
    npm run build       # puts the app in dist/
    npm run installer   # makes the installer; on Windows

GitHub builds the installer, installs it and opens it for every change (`build-windows.yml`).

**server/**, on the main PC:

- `start.ts`: starts everything. `main.ts` is the same for developing.
- `school.ts`: staff, classes, students, exams and results. Every rule is here, not in the routes.
- `licensing.ts`: activates online, downloads questions, then works offline from the signed licence.
- `discovery.ts`: lets student PCs find the main PC.
- `db.ts`: one SQLite file, using the SQLite built into Node.
- `backups.ts`, `backup-file.ts`: a daily backup, and bringing one back. Each file is locked with the licence key. Question packs are left out, as they download again.
- `own.ts`: a student's own PC. A small server only this PC can reach, and a database in the student's Windows account. The work is in `apps/core/src/personal.ts`, which the Android app will share: linking, downloading subjects, papers, the clock and results. Results stay on the PC for now.
- `updates.ts`: says when a newer version is out, downloads it when an admin asks, and hands it to student PCs at `/setup`.
- `setup.ts`: the `/setup` page. Windows 7 and 8 can't run the app, so they get a shortcut that opens Chrome full screen.
- `screens.ts`: serves the built screens from `apps/ui`.
- `http.ts`: the routes. Student PCs ask for news every 2 seconds, which copes with bad networks better than a held-open connection.

**app/**, the window around it:

- `main.ts`: the window, the exam lock on student PCs, and closing safely.
- `start.html`: what this PC is for, and finding the main PC.
- `config.ts`: where data is kept, `C:\ProgramData\Acadmate`.

## Releasing a version

Installed apps read `https://acadmate.com.ng/app/windows.txt`, which is `public/app/windows.txt` here. They trust it only when it is signed with the release key, which stays off GitHub. Its public half is in `build.mjs`.

1. Raise `version` in `package.json`, merge, and download the installer GitHub built from `master`.
2. Upload it to a GitHub release, such as `app-v0.3.0`.
3. `node release.mjs sign --key FILE --installer Acadmate-Setup-0.3.0.exe --url ADDRESS --notes "What is new, for the school."`
4. Merge the changed `windows.txt`. Apps see it within a day, or when an admin presses Check for updates.

If the key is lost, installed apps can't be updated from inside. Each school would have to run a new installer by hand.

To build against another licence service, set `ACADMATE_API` and `ACADMATE_LICENCE_PUBLIC_KEY` before `npm run build`.
