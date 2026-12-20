#!/usr/bin/env bash
set -euo pipefail

echo "============================================================"
echo "  Nike Digital Commerce — AWS Lightsail (2GB RAM) VPS Setup"
echo "============================================================"

# 1. Create 4GB Swapfile (essential for 2GB RAM instances)
if ! swapon --show | grep -q '/swapfile'; then
  echo "[1/5] Creating 4GB swapfile..."
  sudo fallocate -l 4G /swapfile
  sudo chmod 600 /swapfile
  sudo mkswap /swapfile
  sudo swapon /swapfile
  if ! grep -q '/swapfile' /etc/fstab; then
    echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
  fi
  sudo sysctl -w vm.swappiness=20 >/dev/null
  echo 'vm.swappiness=20' | sudo tee /etc/sysctl.d/99-swap.conf >/dev/null
  # Elasticsearch requires vm.max_map_count >= 262144
  sudo sysctl -w vm.max_map_count=262144 >/dev/null
  echo 'vm.max_map_count=262144' | sudo tee /etc/sysctl.d/99-elasticsearch.conf >/dev/null
else
  echo "[1/5] Swapfile already active."
  sudo sysctl -w vm.max_map_count=262144 >/dev/null || true
fi

# 2. Install Docker + Compose plugin
if ! command -v docker >/dev/null 2>&1; then
  echo "[2/5] Installing Docker Engine & Compose plugin..."
  sudo apt-get update -y
  sudo apt-get install -y ca-certificates curl gnupg git
  curl -fsSL https://get.docker.com | sudo sh
  sudo usermod -aG docker "$USER"
else
  echo "[2/5] Docker already installed."
fi

# 3. Install Node.js 24 LTS & PM2
if ! command -v node >/dev/null 2>&1 || [ "$(node -v | cut -d. -f1 | tr -d v)" -lt 24 ]; then
  echo "[3/5] Installing Node.js 24 LTS..."
  curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
  sudo apt-get install -y nodejs
else
  echo "[3/5] Node.js $(node -v) already installed."
fi

if ! command -v pm2 >/dev/null 2>&1; then
  echo "[3b/5] Installing PM2 globally..."
  sudo npm install -g pm2
fi

# 4. Clone or update repository
REPO_DIR="$HOME/adidas_clone"
if [ ! -d "$REPO_DIR/.git" ]; then
  echo "[4/5] Cloning repository into $REPO_DIR..."
  git clone https://github.com/letrunghungprovip123/adidas_clone.git "$REPO_DIR"
else
  echo "[4/5] Updating repository in $REPO_DIR..."
  cd "$REPO_DIR" && git pull origin main
fi

# 5. Install backend dependencies & compile TypeScript
echo "[5/5] Installing Backend npm dependencies & building..."
cd "$REPO_DIR/AdidasCloneBackEnd"
npm ci --no-audit
NODE_OPTIONS="--max-old-space-size=1024" npm run build

echo ""
echo "✅ VPS SETUP COMPLETE!"
echo ""
echo "Next step (from your Mac Terminal):"
echo "  1) Copy your .env and infra/docker/.env.local to this VPS using scp."
echo "  2) Then run on this VPS:"
echo "       cd ~/adidas_clone/AdidasCloneBackEnd && bash scripts/start-aws-prod.sh"
