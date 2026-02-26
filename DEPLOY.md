# Deploying move37-app to Ubuntu VPS

Target: `move37.fun/h/`
Frontend port: **9101** | API port: **9102**

Everything below is copy-paste ready. Run as root or prefix with `sudo`.

---

## 1. Server prerequisites

```bash
# Update system
apt update && apt upgrade -y

# Install Node.js 20.x (LTS)
curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
apt install -y nodejs

# Verify
node -v   # v20.x
npm -v    # 10.x

# Install nginx and certbot
apt install -y nginx certbot python3-certbot-nginx

# Create app user
useradd -m -s /bin/bash move37 || true
```

## 2. Upload the app

From your local machine:

```bash
# Option A: scp the zip
scp move37-app.zip root@YOUR_SERVER_IP:/tmp/

# On the server:
mkdir -p /opt/move37-app
cd /opt/move37-app
unzip /tmp/move37-app.zip
# Files land inside move37-app/ — move them up if nested:
# mv move37-app/* . && rmdir move37-app

# Option B: rsync (if unzipped locally)
rsync -avz --exclude node_modules ./ root@YOUR_SERVER_IP:/opt/move37-app/
```

## 3. Install dependencies

```bash
cd /opt/move37-app
npm ci --production
chown -R move37:move37 /opt/move37-app
```

## 4. Environment file

```bash
cp /opt/move37-app/.env.example /opt/move37-app/.env
```

Edit `/opt/move37-app/.env`:

```ini
NODE_ENV=production
FRONTEND_PORT=9101
API_PORT=9102
FRONTEND_ORIGIN=https://move37.fun
API_URL=http://127.0.0.1:9102
```

```bash
chown move37:move37 /opt/move37-app/.env
chmod 600 /opt/move37-app/.env
```

## 5. Systemd services

### 5a. API service

```bash
cat > /etc/systemd/system/move37-api.service << 'UNIT'
[Unit]
Description=move37 API server
After=network.target
Wants=network-online.target

[Service]
Type=simple
User=move37
Group=move37
WorkingDirectory=/opt/move37-app
EnvironmentFile=/opt/move37-app/.env
ExecStart=/usr/bin/node api/server.js
Restart=always
RestartSec=5
StandardOutput=journal
StandardError=journal
SyslogIdentifier=move37-api

# Hardening
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/opt/move37-app
PrivateTmp=true

[Install]
WantedBy=multi-user.target
UNIT
```

### 5b. Frontend service

```bash
cat > /etc/systemd/system/move37-frontend.service << 'UNIT'
[Unit]
Description=move37 Frontend server
After=network.target move37-api.service
Wants=move37-api.service

[Service]
Type=simple
User=move37
Group=move37
WorkingDirectory=/opt/move37-app
EnvironmentFile=/opt/move37-app/.env
ExecStart=/usr/bin/node frontend/server.js
Restart=always
RestartSec=5
StandardOutput=journal
StandardError=journal
SyslogIdentifier=move37-frontend

# Hardening
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/opt/move37-app
PrivateTmp=true

[Install]
WantedBy=multi-user.target
UNIT
```

### 5c. Enable and start

```bash
systemctl daemon-reload
systemctl enable move37-api move37-frontend
systemctl start move37-api move37-frontend

# Verify
systemctl status move37-api
systemctl status move37-frontend
curl -s http://localhost:9102/status | python3 -m json.tool
curl -s http://localhost:9101/h/ | head -5
```

## 6. Nginx configuration

```bash
cat > /etc/nginx/sites-available/move37.fun << 'NGINX'
# move37.fun – all routes under /h/
# Frontend: 9101, API: 9102

server {
    listen 80;
    server_name move37.fun www.move37.fun;

    # Redirect to HTTPS (certbot will add this, but explicit here)
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    server_name move37.fun www.move37.fun;

    # SSL certs (managed by certbot)
    # ssl_certificate /etc/letsencrypt/live/move37.fun/fullchain.pem;
    # ssl_certificate_key /etc/letsencrypt/live/move37.fun/privkey.pem;

    # Security headers
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-XSS-Protection "1; mode=block" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
    add_header Strict-Transport-Security "max-age=63072000; includeSubDomains; preload" always;

    # Gzip
    gzip on;
    gzip_vary on;
    gzip_proxied any;
    gzip_comp_level 6;
    gzip_types text/plain text/css text/xml application/json application/javascript application/xml+rss;

    # ---------------------------------------------------------------
    # API: /h/api/* -> localhost:9102/api/*
    # ---------------------------------------------------------------
    location /h/api/ {
        proxy_pass http://127.0.0.1:9102/api/;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_connect_timeout 10s;
        proxy_read_timeout 30s;
        proxy_send_timeout 30s;
    }

    # ---------------------------------------------------------------
    # API status: /h/api/status -> localhost:9102/status
    # (special case: /status lives at root on the API)
    # ---------------------------------------------------------------
    location = /h/api/status {
        proxy_pass http://127.0.0.1:9102/status;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # ---------------------------------------------------------------
    # Frontend: /h/* -> localhost:9101/h/*
    # ---------------------------------------------------------------
    location /h/ {
        proxy_pass http://127.0.0.1:9101/h/;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_connect_timeout 10s;
        proxy_read_timeout 30s;
    }

    # ---------------------------------------------------------------
    # Root redirect -> /h/
    # ---------------------------------------------------------------
    location = / {
        return 301 /h/;
    }

    # ---------------------------------------------------------------
    # Block everything else
    # ---------------------------------------------------------------
    location / {
        return 404;
    }
}
NGINX
```

### Enable the site

```bash
ln -sf /etc/nginx/sites-available/move37.fun /etc/nginx/sites-enabled/
rm -f /etc/nginx/sites-enabled/default

# Test config
nginx -t

# Reload
systemctl reload nginx
```

## 7. SSL with Let's Encrypt

```bash
certbot --nginx -d move37.fun -d www.move37.fun --non-interactive --agree-tos -m you@move37.fun

# Auto-renewal is set up by default. Verify:
systemctl list-timers | grep certbot
```

After certbot runs, uncomment the `ssl_certificate` lines in the nginx config if certbot did not do it automatically, then `systemctl reload nginx`.

## 8. Firewall (UFW)

```bash
ufw allow OpenSSH
ufw allow 'Nginx Full'
ufw --force enable
ufw status
```

## 9. Verify everything

```bash
# API health
curl -s https://move37.fun/h/api/status | python3 -m json.tool

# API hello
curl -s https://move37.fun/h/api/hello | python3 -m json.tool

# Frontend
curl -sI https://move37.fun/h/

# Confirm no top-level routes leak
curl -sI https://move37.fun/api       # should 404
curl -sI https://move37.fun/login     # should 404
curl -sI https://move37.fun/dashboard # should 404
curl -sI https://move37.fun/          # should 301 -> /h/
```

## 10. Log monitoring

```bash
# Tail API logs
journalctl -u move37-api -f

# Tail frontend logs
journalctl -u move37-frontend -f

# Both
journalctl -u move37-api -u move37-frontend -f
```

## 11. Updates / redeployment

```bash
cd /opt/move37-app

# Pull new code (or scp/rsync)
# git pull origin main

# Install deps
npm ci --production

# Restart
systemctl restart move37-api move37-frontend

# Verify
curl -s http://localhost:9102/status
```

## Troubleshooting

| Symptom | Check |
|---------|-------|
| 502 Bad Gateway | `systemctl status move37-api` / `move37-frontend` |
| Port already in use | `ss -tlnp \| grep 910` |
| Permission denied | `ls -la /opt/move37-app/.env` (should be move37:move37) |
| CORS errors in browser | Check `FRONTEND_ORIGIN` in `.env` matches your domain |
| Nginx config error | `nginx -t` for syntax, `journalctl -u nginx -n 50` for runtime |
