#!/bin/sh
# usage: finish.sh <scene> '<marks json>' [sheet times...]   stops the capture cleanly, saves marks, checks for intruders, makes a contact sheet
id=$1; json=$2; shift 2
touch work/clips/scene_$id.mkv.stop; sleep 3
node save-marks.mjs "$id" "$json" && python verify.py "$id"; python sheet.py "$id" "$@"
