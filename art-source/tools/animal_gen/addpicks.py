import json, sys
p = "picks.json"; d = json.load(open(p))
for a in sys.argv[1:]:
    k, v = a.split("=", 1); d[k] = v
json.dump(d, open(p, "w"), indent=1)
