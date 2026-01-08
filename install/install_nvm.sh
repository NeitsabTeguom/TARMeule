#!/bin/bash

# chmod +x install_nvm.sh

# Installation de nvm (Node Version Manager)
echo "[1/3] Installation de nvm..."
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.39.7/install.sh | bash

# Chargement de nvm dans la session actuelle
export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && \. "$NVM_DIR/nvm.sh"

# Installation de Node.js 20.x (LTS)
echo "[2/3] Installation de Node.js 20.x..."
nvm install 20

# Définir Node.js 20.x comme version par défaut
echo "[3/3] Définir Node.js 20.x comme version par défaut..."
nvm alias default 20

# Vérification
node_version=$(node --version)
npm_version=$(npm --version)
echo "Node.js installé : $node_version"
echo "npm installé : $npm_version"
echo "Installation terminée ! Redémarrez votre terminal ou exécutez : source ~/.bashrc"

