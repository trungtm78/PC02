# Picking the demo clips up again

Two clips of `docs/user-manual/video/` are recorded on a LOCAL stack with invented data. Everything below runs from
the repository root, in Git Bash. Never point any of it at production.

## 1. The stack

```bash
node tools/guide-recorder/demo/prepare-env.cjs          # backend/.env → database pc02_demo_clip, port 3936 (prints key names only)
bash tools/guide-recorder/demo/build-stack.sh           # DROPS and rebuilds pc02_demo_clip: db push, triggers, seeds (about 5 minutes)
bash tools/guide-recorder/demo/start-backend.sh         # background terminal 1; wait for http://127.0.0.1:3936/api/v1/health
bash tools/guide-recorder/demo/start-web.sh             # background terminal 2; http://127.0.0.1:5203
node tools/guide-recorder/demo/seed-demo.cjs            # switches, the fictional people and units, permission templates, mode ENFORCE, default petition flow (safe to run again)
node tools/guide-recorder/demo/make-criteria-xlsx.cjs   # the Excel file clip 1 uploads
node tools/guide-recorder/demo/snapshot.cjs save base   # optional: a state to come back to
```

`backend/.env` is copied from another worktree (`C:/PC02/wt-pf-16/backend/.env`) before `prepare-env.cjs`; it is
ignored by git. The password of every demo account is generated once into `tools/guide-recorder/.work/demo.env`
(ignored). The root `node_modules` (playwright, ffmpeg-static) is a junction to another worktree's install.

The voice: `msedge-tts` is refused by the service (403), so the recorder falls back to the Python package:

```bash
python -m pip install --target tools/guide-recorder/.work/pydeps "edge-tts>=7.3.1"
```

## 2. Recording

A clip is a list of scenes; each scene is recorded on its own and kept in `tools/guide-recorder/.work/<slug>/<scene>/`.
The clip is assembled when every scene is there.

Published clips are short PARTS (an overview card, the scenes with a title card each, a recap card — see
`lib/assemble.mjs`). The three parts of clip 01 share one recording folder (`workSlug`), and so does 02a.

```bash
# clip 01: record the nine scenes once, in order, with a database snapshot after each; then assemble the parts
node tools/guide-recorder/demo/warm-voices.mjs      # every sentence into the voice cache first (the service drops requests for minutes at a time)
bash tools/guide-recorder/demo/record-seq.sh 01-bao-cao-dong-ban-ghi c1 01-to 02-quyen 03-gan-quyen 04-thanh-vien 05-thiet-lap 06-nhap 07-duyet 08-tuy-chon 09-chot-ky
for p in 01a-tao 01b-tao 01c-nhap; do bash tools/guide-recorder/demo/record.sh $p --assemble; done

# clip 02 (after clip 01 or straight after seed-demo.cjs; it needs nothing clip 01 made)
bash tools/guide-recorder/demo/record-seq.sh 02a-tao-quy-trinh c2a 01-quy-trinh 02-lich
bash tools/guide-recorder/demo/record-seq.sh 02b-phan-cong c2b 01-phan-cong 02-ket-qua 03-quyet-dinh
bash tools/guide-recorder/demo/record-seq.sh 02c-theo-doi c2c 01-canh-bao 02-theo-doi 03-ton-dong 04-nhac-viec

# one scene again, or only the assembly
bash tools/guide-recorder/demo/record.sh 02c-theo-doi --scene=01-canh-bao
bash tools/guide-recorder/demo/record.sh 02a-tao-quy-trinh --assemble
```

Parts 01a, 01b, 01c and 02a are recorded at 120% zoom (`zoom` on the board; the recorder keeps full-height boxes
and the document at screen height, or the page slides when a control is brought into view). The recorder prints
`im lặng N giây` for every silence longer than about two seconds: lengthen the sentence or split the step.

The last scene of 02c waits for the reminder job of the backend (every quarter of an hour) before it starts.

Scenes CHANGE the database (a unit is created, a report published...). To record a scene again, bring back the
state before it: `node tools/guide-recorder/demo/snapshot.cjs restore <label>` (the backend may keep running), then
record. Clip 01 starts from the state right after `seed-demo.cjs`.

The sign-in route allows about ten sign-ins a minute; sessions are kept six minutes in `.work/tokens.json`.
After a `restore`, delete that file if a call answers 401.

## 3. Looking at the result

```bash
bash tools/guide-recorder/demo/sheet.sh docs/user-manual/video/<clip>.mp4 20 /tmp/sheet      # four frames per image, one every 20 s
ffprobe -v error -show_entries stream=codec_name,duration -of csv=p=0 docs/user-manual/video/<clip>.mp4
ffmpeg -hide_banner -i docs/user-manual/video/<clip>.mp4 -af volumedetect -vn -f null - 2>&1 | grep mean_volume
```

## 4. Stopping

Stop the two background terminals (backend on 3936, Vite on 5203) and delete `frontend/vite.demo.local.ts`.
