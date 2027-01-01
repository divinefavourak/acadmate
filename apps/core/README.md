# Exam engine for the apps

Plain TypeScript shared by the Windows and Android apps: drawing papers, marking, the exam room, licences and question packs. No Node, React or database code, so it runs in both.

    npm test    # Node 24 or later, nothing to install

`test/same-as-api.test.ts` runs the API's own code next to this copy. If it fails, someone changed a rule in `acadmate-api` and it has to change here too.
