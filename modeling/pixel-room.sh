#!/bin/sh
# Pack the authored atlas at its native in-game pixel density.
set -eu
cd "$(dirname "$0")"
ffmpeg -hide_banner -loglevel error -nostdin -y -i pixel-room.png -i pixel-finishes.png -i pixel-doors.png -filter_complex '
  [0:v]format=rgb24,split=2[w][f];
  [w]crop=1536:340:0:0,scale=288:64:flags=area[wall];
  [2:v]format=rgb24,split=8[a][b][c][d][e][g][h][i];
  [a]crop=310:582:45:52,scale=31:58:flags=area[wood];
  [b]crop=310:582:423:52,scale=31:58:flags=area[steel];
  [c]crop=310:582:806:52,scale=31:58:flags=area[vent];
  [d]crop=310:582:1186:52,scale=31:58:flags=area[bar];
  [wood][steel][vent][bar]hstack=inputs=4,pad=144:58:0:0[front];
  [e]crop=310:242:45:744,scale=36:28:flags=area[woodside];
  [g]crop=310:242:423:744,scale=36:28:flags=area[steelside];
  [h]crop=310:242:806:744,scale=36:28:flags=area[ventside];
  [i]crop=310:242:1186:744,scale=36:28:flags=area[barside];
  [woodside][steelside][ventside][barside]hstack=inputs=4,pad=144:58:0:0[side];
  [front][side]hstack=inputs=2[doors];
  [f]crop=1536:339:0:685,scale=288:72:flags=area[floor];
  [1:v]format=rgb24,split=8[w1][f1][w2][f2][w3][f3][w4][f4];
  [w1]crop=766:261:1:1,scale=288:64:flags=area[tile];
  [f1]crop=766:242:1:263,scale=288:72:flags=area[mosaic];
  [w2]crop=765:261:769:1,scale=288:64:flags=area[hotel];
  [f2]crop=745:238:770:265,scale=288:72:flags=area[rug];
  [w3]crop=766:254:1:514,scale=288:64:flags=area[pipes];
  [f3]crop=706:211:4:769,scale=288:72:flags=area[concrete];
  [w4]crop=766:255:769:513,scale=288:64:flags=area[blue];
  [f4]crop=764:207:770:770,scale=288:72:flags=area[vintage];
  [wall][doors][floor][tile][mosaic][hotel][rug][pipes][concrete][blue][vintage]vstack=inputs=11[atlas]
' -map '[atlas]' -frames:v 1 -pix_fmt rgb24 -update 1 ../public/pixel/room.png
