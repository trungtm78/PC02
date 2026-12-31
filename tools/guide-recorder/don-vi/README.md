# Guide of the 17 units (Đội 2-6, Cơ sở 1-2, Tổ công tác Số 1-10)

One HTML file with six narrated clips inside. The example unit is Tổ công tác Số 1. Recorded on commit `7942f4ce`.

| File | What |
| --- | --- |
| `content.mjs` | the text of the guide |
| `../storyboards/don-vi.mjs` | narration and actions of the clips `dv1` … `dv6` |
| `seed.cjs` | invented data and the rights of the units, on the local database `pc02_guide_dvx` |
| `list-voices.mjs`, `voices.py` | the voices, before recording (only the narration goes to the voice service) |
| `web.cjs` | serves a built web app and passes `/api` on |
| `shots.mjs` | the still picture |
| `build-page.mjs` | the single file, and the folder version |

## Again, from nothing

The migrations cannot build an empty database (the first one expects tables), so the schema is pushed, then the
migrations are replayed for their triggers, functions and the generated column `petitions.sortReceivedDate`:

1. `git archive <commit> backend frontend VERSION` into a folder outside the repository; link `node_modules` of both.
2. `prisma db push`; drop the plain column `sortReceivedDate`; run every `migration.sql` with `ON_ERROR_STOP=0`.
3. `seed.ts`, `seed-quyen.ts`, `seed-feature-flags.ts`, `seed-document-numbers.ts`.
4. Start the backend on 3990 (own JWT keys and `TOTP_ENCRYPTION_KEY`, `THROTTLE_DISABLE=true`) from that folder, so no
   `.env` is read; `vite build` there; `node web.cjs <dist> 5190 3990`; `node seed.cjs`. Dump the database now.
5. Voices: `node list-voices.mjs | python voices.py`.
6. Try a clip without voice or film, one picture per step in `.work/dry`: `GUIDE_DRY=1 node run-all.mjs --only=dv3 …`
7. Restore the dump, then record in order dv1 … dv6 (a clip uses what the one before made):
   `node tools/guide-recorder/run-all.mjs --only=dv1 --out=<clips> --base-url=http://127.0.0.1:5190 --api-url=http://127.0.0.1:3990/api/v1 --viewport=1366x768 --sub-band=84`
8. `<clip>.time` beside each clip holds its length (`1:29`), then `build-page.mjs`.

Variables: `DATABASE_URL`, `GUIDE_BACKEND`, `GUIDE_DEMO_PASS`, `SEED_ADMIN_PASSWORD`, `GUIDE_SAMPLE_FILE` (the file clip 3 sends).

The contact people are left blank on purpose: search `LIEN-HE` in `build-page.mjs` or in the finished file.
