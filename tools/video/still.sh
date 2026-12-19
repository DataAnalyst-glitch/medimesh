#!/bin/sh
# One still of the page viewport exactly as the final video frames it (1920x950 CSS px). usage: still.sh out.png
ffmpeg -v error -y -f gdigrab -draw_mouse 0 -offset_x 108 -offset_y 165 -video_size 1920x950 -i desktop -frames:v 1 -vf "crop=1908:938:6:6,scale=1920:950" "$1"
