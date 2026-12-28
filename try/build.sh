#!/bin/sh
# Makes build/try: the app's own screen (app/assets/index.html, unchanged) with phone.js standing in for Android.
set -e
cd "$(dirname "$0")/.."
rm -rf build/try && mkdir -p build/try
python3 - <<'P'
import base64
s=open('app/assets/index.html',encoding='utf-8').read()
def swap(a,b):
    global s
    assert s.count(a)==1,a
    s=s.replace(a,b)
i=s.index('<meta http-equiv="Content-Security-Policy"'); s=s[:i]+s[s.index('\n',i)+1:]
swap('src:url(num.woff2)','src:url(data:font/woff2;base64,'+base64.b64encode(open('app/assets/num.woff2','rb').read()).decode()+')')
swap('</head>','<style>html{scrollbar-width:none}</style>\n<script src="phone.js"></script>\n</head>')
open('build/try/app.html','w',encoding='utf-8').write(s)
P
cp try/index.html try/phone.js build/try/
