"""Makes the missing voices listed on stdin (list-voices.mjs). Needs the package edge-tts and the Internet."""
import asyncio, json, os, sys
import edge_tts

async def one(gate, item):
    async with gate:
        for attempt in range(6):
            try:
                tmp = item["file"] + ".part"
                await asyncio.wait_for(edge_tts.Communicate(item["text"], "vi-VN-HoaiMyNeural", rate="-4%").save(tmp), 40)
                if os.path.getsize(tmp) > 0:
                    os.replace(tmp, item["file"]); return True
            except Exception as e:
                err = type(e).__name__
            await asyncio.sleep(1.5 * (attempt + 1))
        print("MISSING", err, item["text"][:50]); return False

async def main():
    items = json.loads(sys.stdin.buffer.read().decode("utf8"))
    gate = asyncio.Semaphore(4)
    done = await asyncio.gather(*(one(gate, i) for i in items))
    print(sum(done), "/", len(items))
asyncio.run(main())
