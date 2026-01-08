#!/bin/bash

# chmod +x install_node.sh

# Mise à jour des paquets existants
echo "[1/5] Mise à jour des paquets..."
sudo apt update && sudo apt upgrade -y

# Installation des dépendances nécessaires
echo "[2/5] Installation des dépendances..."
sudo apt install -y curl gnupg2

# Ajout du dépôt NodeSource pour Node.js 20.x (LTS)
echo "[3/5] Ajout du dépôt NodeSource..."
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -

# Installation de Node.js et npm
echo "[4/5] Installation de Node.js et npm..."
sudo apt install -y nodejs

# Vérification des versions installées
echo "[5/5] Vérification des versions..."
node_version=$(node --version)
npm_version=$(npm --version)

echo "Node.js installé : $node_version"
echo "npm installé : $npm_version"

# Message de confirmation
echo "Installation terminée avec succès !"

