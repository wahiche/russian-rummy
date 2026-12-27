# Russian Rummy — online room server

A single Node program that serves the game page and the room WebSocket on the same
HTTPS address, so friends can join a room by code from any phone.

## Run locally
    node server.js            # http://127.0.0.1:8080

## Deploy on Render (free)
1. Push this folder to a GitHub repository.
2. Render dashboard → New → Web Service → pick the repository.
3. Runtime: Node · Build command: (leave empty) · Start command: `node server.js`
   · Instance type: Free.
4. Add environment variable `RR_NO_SAVE` = `1` (Render's free disk is wiped on
   every restart; rooms live in memory instead).
5. Render gives you `https://<name>.onrender.com` — choose **New game** → **Friends online**, then share the room code. The game starts automatically when the selected number of players have joined.

`render.yaml` in this folder can do steps 3–4 for you if you use "New → Blueprint".

Free instances sleep after 15 minutes without traffic; the first visitor waits
about a minute while it wakes.
