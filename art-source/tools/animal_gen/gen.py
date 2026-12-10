import json, re, sys, time, uuid, urllib.request, os, random

SERVER = "http://127.0.0.1:8188"
ART = "D:/ProjectStripperGame/art-source"
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "out")
os.makedirs(OUT, exist_ok=True)

ADULT_TAIL = ""

def parse_prompts():
    md = open(f"{ART}/GROK_PROMPTS.md", encoding="utf-8").read()
    items = {}
    for m in re.finditer(r"### `([^`]+)`\n(.*?)```\n(.*?)\n```", md, re.S):
        name, meta, prompt = m.group(1), m.group(2), m.group(3)
        att = re.search(r"Attach `([^`]+)`", meta)
        items[name] = dict(prompt=prompt, done="✅" in meta, warn="⚠️" in meta or "redo" in meta,
                           attach=att.group(1) if att else None)
    return items

def clean(prompt):
    # drop sentences that talk about an attached reference (Flux can't see it)
    sents = re.split(r"(?<=\.)\s+", prompt)
    keep = [s for s in sents if "attached" not in s.lower() and not s.lower().startswith("match the exact")]
    return " ".join(keep)

def size_for(prompt):
    p = prompt
    if "Portrait 2:3" in p: return 832, 1248
    if "16:9" in p: return 1344, 768
    if "Portrait 3:4" in p: return 896, 1184
    if "4:3" in p: return 1152, 864
    if "3:1" in p: return 1536, 512
    if "8:1" in p: return 2048, 256
    return 1024, 1024

def post(path, data):
    req = urllib.request.Request(SERVER + path, data=json.dumps(data).encode(), headers={"Content-Type": "application/json"})
    return json.loads(urllib.request.urlopen(req).read())

def upload(path):
    boundary = uuid.uuid4().hex
    fn = os.path.basename(path)
    body = (f"--{boundary}\r\nContent-Disposition: form-data; name=\"image\"; filename=\"{fn}\"\r\nContent-Type: image/png\r\n\r\n").encode()
    body += open(path, "rb").read()
    body += f"\r\n--{boundary}\r\nContent-Disposition: form-data; name=\"overwrite\"\r\n\r\ntrue\r\n--{boundary}--\r\n".encode()
    req = urllib.request.Request(SERVER + "/upload/image", data=body, headers={"Content-Type": f"multipart/form-data; boundary={boundary}"})
    return json.loads(urllib.request.urlopen(req).read())["name"]

def workflow(prompt, w, h, seed, prefix, init=None, denoise=1.0, steps=28, guidance=3.5, mask=None):
    g = {
        "1": {"class_type": "CheckpointLoaderSimple", "inputs": {"ckpt_name": "flux1-dev-fp8.safetensors"}},
        "2": {"class_type": "CLIPTextEncode", "inputs": {"text": prompt, "clip": ["1", 1]}},
        "3": {"class_type": "FluxGuidance", "inputs": {"conditioning": ["2", 0], "guidance": guidance}},
        "4": {"class_type": "CLIPTextEncode", "inputs": {"text": "", "clip": ["1", 1]}},
        "6": {"class_type": "KSampler", "inputs": {"model": ["1", 0], "positive": ["3", 0], "negative": ["4", 0],
              "latent_image": ["5", 0], "seed": seed, "steps": steps, "cfg": 1.0, "sampler_name": "euler",
              "scheduler": "simple", "denoise": denoise}},
        "7": {"class_type": "VAEDecode", "inputs": {"samples": ["6", 0], "vae": ["1", 2]}},
        "8": {"class_type": "SaveImage", "inputs": {"images": ["7", 0], "filename_prefix": prefix}},
    }
    if init:
        g["10"] = {"class_type": "LoadImage", "inputs": {"image": init}}
        g["11"] = {"class_type": "ImageScale", "inputs": {"image": ["10", 0], "upscale_method": "lanczos", "width": w, "height": h, "crop": "center"}}
        g["12"] = {"class_type": "VAEEncode", "inputs": {"pixels": ["11", 0], "vae": ["1", 2]}}
        if mask:
            g["13"] = {"class_type": "LoadImageMask", "inputs": {"image": mask, "channel": "red"}}
            g["5"] = {"class_type": "SetLatentNoiseMask", "inputs": {"samples": ["12", 0], "mask": ["13", 0]}}
        else:
            g["5"] = ["12"]
            g["5"] = {"class_type": "LatentMultiply", "inputs": {"samples": ["12", 0], "multiplier": 1.0}}
    else:
        g["5"] = {"class_type": "EmptySD3LatentImage", "inputs": {"width": w, "height": h, "batch_size": 1}}
    return g

def run(g):
    pid = post("/prompt", {"prompt": g, "client_id": "claude"})["prompt_id"]
    while True:
        time.sleep(2)
        hist = json.loads(urllib.request.urlopen(f"{SERVER}/history/{pid}").read())
        if pid in hist:
            st = hist[pid].get("status", {})
            if st.get("status_str") == "error":
                raise RuntimeError(json.dumps(st)[:2000])
            outs = []
            for node in hist[pid]["outputs"].values():
                for im in node.get("images", []):
                    outs.append(im)
            return outs

def fetch(im, dest):
    url = f"{SERVER}/view?filename={urllib.parse.quote(im['filename'])}&subfolder={urllib.parse.quote(im['subfolder'])}&type={im['type']}"
    open(dest, "wb").write(urllib.request.urlopen(url).read())

import urllib.parse

# extra prompt text per item (fixes noted in the md, plus adult emphasis)
EXTRA = {
    "head_human_medium_female.png": " Very light subtle blush, more defined cheekbones and jaw, mature adult face of a woman in her thirties.",
    "head_raccoon.png": " With a short neck below the chin, whiskers kept inside the face.",
    "head_monkey.png": " Soft painted gouache texture, with a short neck below the chin.",
    "head_owl.png": " With a short feathered neck below the face.",
}

OUTFIT_FIX = {
    "outfit_red_gown.png": "an elegant floor-length red sequin evening gown with long fitted sleeves and a modest high neckline, the skirt reaching the floor and hiding the feet",
    "outfit_purple_gown.png": "an elegant floor-length purple satin evening gown with long sleeves, a draped skirt reaching the floor, and a gold necklace",
    "outfit_party_dress.png": "a grown-up pink knee-length cocktail dress with three-quarter sleeves and a fitted waist, sheer black tights and black high heels",
    "outfit_corset_gown.png": "a long-sleeved black lace blouse with a black corset vest over it and a long full black skirt reaching the floor",
    "outfit_tutu.png": "a black long-sleeved top with a gold chain necklace, a rainbow tulle tutu skirt over black leggings, and black ankle boots",
}

INIT_OVERRIDE = None
def job(name, items, n=2, denoise=None, extra=""):
    if name in ("head_human_light_female_v2.png", "head_human_light_female_blue.png"):
        base = items["head_human_light_female.png"]["prompt"]
        if name.endswith("blue.png"):
            base = base.replace("light skin,", "light skin and soft blue eyes,")
        it = dict(prompt=base, attach="head_human_dark_female.png")
        extra = " Lighter blush, more defined cheekbones and jaw, mature adult face of a woman in her thirties." + extra
    else:
        it = dict(items[name])
    if name in OUTFIT_FIX:
        it["prompt"] = re.sub(r"Dress the body in [^.]*\.", "Dress the body in " + OUTFIT_FIX[name] + ".", it["prompt"])
    prompt = clean(it["prompt"]) + EXTRA.get(name, "") + extra + " Clean image with no signature, no watermark, no lettering."
    if name.startswith("outfit_"):
        prompt += " The head is a plain smooth featureless light-grey ball with no face: no eyes, no nose, no mouth."
    w, h = size_for(it["prompt"])
    init = None; mask = None
    if name.startswith("outfit_"):
        init = upload(f"{ART}/base_mannequin.png"); d = denoise or 0.92
        mask = upload(os.path.join(os.path.dirname(os.path.abspath(__file__)), "outfit_mask.png"))
    elif name.startswith("head_"):
        ref = "head_human_light_female.png" if "human" in name else "head_human_dark_female.png"
        init = upload(f"{ART}/{INIT_OVERRIDE or ref}"); d = denoise or 0.82
    elif not name.startswith("bg_"):
        d = 1.0
    else:
        d = 1.0
    stem = name[:-4]
    res = []
    for i in range(n):
        seed = random.randint(1, 2**31)
        outs = run(workflow(prompt, w, h, seed, f"stage/{stem}", init if d < 1 else None, d, mask=mask))
        dest = os.path.join(OUT, f"{stem}__{seed}.png")
        fetch(outs[0], dest)
        res.append(dest)
        print(dest, flush=True)
    return res

if __name__ == "__main__":
    global_init = None
    items = parse_prompts()
    args = sys.argv[1:]
    n = 2
    den = None
    extra = ""
    names = []
    for a in args:
        if a.startswith("n="): n = int(a[2:])
        elif a.startswith("d="): den = float(a[2:])
        elif a.startswith("x="): extra = " " + a[2:]
        elif a.startswith("init="): INIT_OVERRIDE = a[5:]
        else: names.append(a)
    for nm in names:
        try:
            job(nm, items, n, den, extra)
        except Exception as e:
            print("FAIL", nm, e, flush=True)




