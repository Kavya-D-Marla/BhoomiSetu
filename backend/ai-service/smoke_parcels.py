import threading, time, subprocess, os
os.environ['DATABASE_URL']=''
import uvicorn
server=uvicorn.Server(uvicorn.Config('app.main:app',port=18764))
t=threading.Thread(target=server.run,daemon=True)
t.start()
while t.is_alive() and not server.started: time.sleep(.1)
assert server.started
try:
 subprocess.run(['node','smoke-parcels.mjs'],cwd='../..',env=dict(os.environ,VITE_AI_API_URL='http://127.0.0.1:18764',VITE_ML_API_BASE_URL=''),check=True)
finally:
 server.should_exit=True
 t.join()
