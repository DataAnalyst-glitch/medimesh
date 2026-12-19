#!/bin/sh
# Screen capture of the Chrome PAGE VIEWPORT only (1920x950 at screen offset 108,165), 30 fps, cursor hidden.
# The wall-clock start (epoch ms) is written next to the video so page marks (Date.now) can be lined up with video time;
# CAPTURE_LAG (build.py) corrects the small gdigrab start-up delay, calibrated once from a visible mark.
# usage: capture.sh <output.mkv> [max_seconds]
date +%s%3N > "$1.start"
exec ffmpeg -v error -y -f gdigrab -use_wallclock_as_timestamps 1 -framerate 30 -draw_mouse 0 -offset_x 108 -offset_y 165 -video_size 1920x950 -i desktop -t "${2:-120}" -vf "format=yuv420p" -c:v libx264 -preset ultrafast -crf 14 -f matroska "$1"
