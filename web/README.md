# The website

Next.js (App Router), React and plain CSS, with Neon for the database and sign-in. To see it with demo data, run `make demo` in the folder above.

| Where | What |
|---|---|
| `app/page.tsx` | The sign-in page |
| `app/(app)/` | Everything behind it: students' pages, `setter/`, `admin/` |
| `components/` | What several pages share |
| `lib/play.ts` | What a student may see: hidden scores and errors are cut here, on the server. `api/submissions.py` has the same rules; change both |
| `lib/api.ts` | Calls to the API, on behalf of the signed-in person |
| `app/globals.css`, `app/styles/` | Colours, type and spacing; one stylesheet per area; `motion.css` for page transitions |

- Pages read the database themselves, so they open while the API sleeps. What needs the judge or file storage goes through the API.
- Every page and every action checks the person's role itself (`requireUser`, `requireSetter`, `requireAdmin`). A layout's check doesn't protect the pages under it.
- `npx tsc --noEmit` and `npm run lint` must be clean; `make test` runs both.
