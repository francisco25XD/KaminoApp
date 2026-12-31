#!/usr/bin/env python3
"""Genera una grilla OSM FICTICIA (solo para pruebas sin descargar OpenStreetMap)."""
N = 60                      # 60 x 60 esquinas, aprox. 100 m entre sí
LAT0, LON0 = -29.440, -66.885
DLAT, DLON = 0.0009, 0.00103
nid = lambda i, j: i * N + j + 1
print('<?xml version="1.0" encoding="UTF-8"?>\n<osm version="0.6">')
for i in range(N):
    for j in range(N):
        print(f'<node id="{nid(i,j)}" version="1" lat="{LAT0+i*DLAT:.6f}" lon="{LON0+j*DLON:.6f}"/>')
way = 0
for horizontal in (True, False):
    for a in range(N):
        way += 1
        refs = "".join(f'<nd ref="{nid(a,b) if horizontal else nid(b,a)}"/>' for b in range(N))
        print(f'<way id="{way}" version="1">{refs}<tag k="highway" v="residential"/>'
              f'<tag k="name" v="Calle ficticia {way}"/></way>')
print('</osm>')
