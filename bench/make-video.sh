#!/usr/bin/env bash
# Makes four stand-in "live streams" for the bench (no real stream content):
# generated patterns, 60 s each, as 2 s HLS pieces at 1080p60, 720p60 and
# 480p30, like Twitch's qualities. Output: bench/media/<channel>/<quality>/.
set -euo pipefail
cd "$(dirname "$0")"
OUT=${OUT:-media}
DUR=${DUR:-60}
FONT=/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf
label() { echo "drawtext=fontfile=$FONT:text='$1':fontcolor=white@0.85:fontsize=h/18:x=w*0.04:y=h*0.06:box=1:boxcolor=black@0.35:boxborderw=18"; }
declare -A SRC
SRC[aurora]="gradients=s=1920x1080:r=60:speed=0.006:n=3:seed=3:c0=0x3b1d6e:c1=0x0f5c7a:c2=0x7a2e5c,$(label 'Sample stream 1')"
SRC[fractal]="mandelbrot=s=480x270:r=60:maxiter=96:start_scale=2.6:end_scale=1.4:end_pts=$DUR:start_x=-0.75:start_y=0:outer=normalized_iteration_count,scale=1920:1080,hue=h=t*6,$(label 'Sample stream 2')"
SRC[petri]="life=s=480x270:r=60:mold=12:life_color=#7cf0c8:death_color=#14202c:mold_color=#2a5a7a:ratio=0.12:stitch=1,scale=1920:1080:flags=neighbor,$(label 'Sample stream 3')"
SRC[lattice]="cellauto=s=960x540:r=60:rule=110:random_fill_ratio=0.5,scale=1920:1080:flags=neighbor,lutrgb=r=val*0.4+40:g=val*0.3+60:b=val*0.6+90,$(label 'Sample stream 4')"
# A calmer set for the README's preview clip (SET=preview): smooth
# pictures that keep the clip small.
if [ "${SET:-}" = preview ]; then
  OUT=${OUT:-media-preview}
  [ "$OUT" = media ] && OUT=media-preview
  SRC[aurora]="gradients=s=1920x1080:r=60:speed=0.004:n=3:seed=3:c0=0x3b1d6e:c1=0x0f5c7a:c2=0x7a2e5c,$(label 'Sample stream 1')"
  SRC[fractal]="mandelbrot=s=640x360:r=60:maxiter=128:start_scale=2.4:end_scale=2.0:end_pts=$((DUR*60)):start_x=-0.75:start_y=0:outer=normalized_iteration_count,scale=1920:1080,hue=h=t*2,$(label 'Sample stream 2')"
  SRC[petri]="life=s=64x36:r=4:mold=25:life_color=#7cf0c8:death_color=#14202c:mold_color=#2a5a7a:ratio=0.3:stitch=1,scale=1920:1080:flags=neighbor,fps=60,$(label 'Sample stream 3')"
  SRC[lattice]="gradients=s=1920x1080:r=60:speed=0.006:n=4:seed=11:c0=0x1d3b6e:c1=0x6e5a1d:c2=0x1d6e4a:c3=0x6e1d3b,$(label 'Sample stream 4')"
fi
freqs=(220 330 440 550); i=0
for ch in aurora fractal petri lattice; do
  [ -f "$OUT/$ch/480p30/index.m3u8" ] && { i=$((i+1)); continue; }
  for q in 1080p60 720p60 480p30; do mkdir -p "$OUT/$ch/$q"; done
  f=${freqs[$i]}; i=$((i+1))
  ffmpeg -hide_banner -loglevel error -y \
    -f lavfi -t "$DUR" -i "${SRC[$ch]}" \
    -f lavfi -t "$DUR" -i "sine=f=$f:r=48000,volume=0.2" \
    -filter_complex "[0:v]format=yuv420p,split=3[a][b][c];[b]scale=1280:720[b2];[c]scale=852:480,fps=30[c2]" \
    -map "[a]" -map 1:a -c:v libx264 -preset veryfast -profile:v high -b:v 6000k -maxrate 6000k -bufsize 6000k -g 120 -keyint_min 120 -sc_threshold 0 -c:a aac -b:a 160k \
      -f hls -hls_time 2 -hls_list_size 0 -hls_segment_filename "$OUT/$ch/1080p60/s%03d.ts" "$OUT/$ch/1080p60/index.m3u8" \
    -map "[b2]" -map 1:a -c:v libx264 -preset veryfast -profile:v main -b:v 3000k -maxrate 3000k -bufsize 3000k -g 120 -keyint_min 120 -sc_threshold 0 -c:a aac -b:a 160k \
      -f hls -hls_time 2 -hls_list_size 0 -hls_segment_filename "$OUT/$ch/720p60/s%03d.ts" "$OUT/$ch/720p60/index.m3u8" \
    -map "[c2]" -map 1:a -c:v libx264 -preset veryfast -profile:v main -b:v 1400k -maxrate 1400k -bufsize 1400k -g 60 -keyint_min 60 -sc_threshold 0 -c:a aac -b:a 160k \
      -f hls -hls_time 2 -hls_list_size 0 -hls_segment_filename "$OUT/$ch/480p30/s%03d.ts" "$OUT/$ch/480p30/index.m3u8"
  echo "made $ch"
done
