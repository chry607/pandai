# PandAI

Where UP Diliman's ICAIC group practises: problems written by the coach, practice on your own machine, timed mock contests judged like the real one, and the things around them: ratings, a forum, study plans, notes on the whole syllabus.

- **Students and problem setters:** the guides are on the website, under **Syllabus**, together with a page on each area of the ICAIC syllabus. Their text is in [`web/content/`](web/content).
- **How it works, what it costs and why:** [PLAN.md](PLAN.md)

| Folder | What it is | Where it runs |
|---|---|---|
| `web/` | The website (Next.js) | Vercel |
| `api/` | The API (FastAPI) and the database schema | Render |
| `grader/` | The judge | Modal; the same harness runs on students' machines |
| `cli/` | The `pandai` command | Students' and setters' computers |
| `tasks/` | Example problems | |
| `dev/` | All of it on one computer, with demo data | Yours |

The database and sign-in are on Neon, files on Cloudflare R2, student kits on Hugging Face.

## On your computer
You need [uv](https://docs.astral.sh/uv/), Node 22.13 or newer, and Docker running. Once:

```bash
uv venv --python 3.13
uv pip install -e ".[contest]" -r api/requirements.txt pytest
npm install --prefix web
```

Then, whenever you want to try it:

```bash
make demo
```

Open http://localhost:3100. Everyone's password is `practice-demo`:

| Student number | Who |
|---|---|
| 900000000 | Admin |
| 900000001 | Problem setter |
| 202400001 to 202400008 | Students |

Nothing leaves your computer: sign-in, the judge and file storage are small local stand-ins (`dev/`), and Postgres runs in Docker. Every start begins with fresh demo data; `make demo ARGS=--keep` continues with the last. Ctrl-C stops everything but Postgres (`docker stop icaic-pg`).

`make test` runs every check: the judge, the API against a real Postgres, the command line, the linters.

**Task data is not on GitHub**, because it holds hidden inputs and labels. Without `tasks/*/data` the demo starts with no problems and the tests that need a problem are skipped.

**`npm run dev` in `web/` is not the demo.** It uses the Neon **Dev** branch and the dev API, from `web/.env.development.local`. Only `npm run build` and `npm start` read `web/.env.production.local`. Only one `next dev` can run in `web/` at a time, so stop it before `make demo`.

To use the command line with the demo, make a token on its Command line page, then:

```bash
source .venv/bin/activate
export PANDAI_API=http://localhost:8000 PANDAI_CONFIG=/tmp/icaic-demo.json
pandai login
```

## Put it online
The settings each part needs are listed in [`.env.example`](.env.example) and [`web/.env.example`](web/.env.example).

1. **Database.** `DATABASE_URL='…' make migrate`. It adds what is missing and can be run again at any time. In Neon Auth, trust the website's address exactly as the browser sends it: `https://site.example`, with no slash at the end.
2. **Judge.** Make the Modal secret `icaic-hf` with `HF_TOKEN`, then `modal deploy grader/runner.py`. Once `tabular-demo` is published (`pandai task publish tasks/tabular-demo`, when everything below is up), check the judge with `modal run grader/runner.py::evil`: solutions that attack it, each with the verdict it must get (about $0.10).
3. **Files.** Make a private R2 bucket, then in `api/`: `python admin.py r2-cors https://site.example`. List every address of the website; the command replaces the old list.
4. **API.** [`render.yaml`](render.yaml) describes the service.
5. **Website.** A Vercel project with `web` as its root directory.
6. **The first admin**, in `api/`: `python admin.py add-login 201900001 --name "…" --role admin`. Everyone else gets an account from an admin, on the website.

Two databases, one judge: a development copy needs its own Neon branch, API and website, but shares the Modal app, the bucket and Hugging Face with the real site. Give test problems their own ids.

The photo on the sign-in page is by Kej Andrés, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
