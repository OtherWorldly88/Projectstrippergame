# usage: pick.sh name seed  -> copies out/name__seed.png to art-source/outfit_name.png if not present
A=D:/ProjectStripperGame/art-source
while [ $# -ge 2 ]; do
  if [ -e "$A/outfit_$1.png" ]; then echo "EXISTS outfit_$1.png (kept)"; else cp "out/$1__$2.png" "$A/outfit_$1.png" && echo "saved outfit_$1.png"; fi
  shift 2
done
