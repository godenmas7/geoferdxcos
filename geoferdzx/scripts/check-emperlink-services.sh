#!/usr/bin/env bash
# ==============================================================================
# Geoferdzx Script Hub — Cek Layanan Operasional EMPER LINK (100% READ-ONLY)
# ==============================================================================
set -u

STB1_IP="${STB1_IP:-100.112.247.3}"
SUPABASE_KEEP_URL="${SUPABASE_KEEP_URL:-https://pircnfpuilxkeidoczyx.supabase.co/rest/v1/keep_alive?select=id&limit=1}"

echo "=== Cek Endpoint EMPER LINK dari $(hostname) ==="
echo "Waktu: $(TZ=Asia/Jakarta date '+%d %b %Y %H:%M:%S WIB')"
echo ""

probe() {
  local label="$1" url="$2"
  local out code t
  out=$(curl -sS -o /dev/null -w "%{http_code}|%{time_total}" --max-time 5 "$url" 2>/dev/null || echo "000|5.0")
  code="${out%%|*}"
  t="${out##*|}"
  printf "%-32s -> HTTP %-3s (%ss)\n" "$label" "$code" "$t"
}

probe "CasaOS STB 1 (:80)" "http://${STB1_IP}/"
probe "n8n Healthz (:5678)" "http://${STB1_IP}:5678/healthz"
probe "n8n Command Poll" "http://${STB1_IP}:5678/webhook/bigseller-command-poll"
probe "OpenWA API (:2785)" "http://${STB1_IP}:2785/"
probe "STB 1 Metrics Agent (:8810)" "http://${STB1_IP}:8810/health"
probe "Supabase Cloud reachable" "$SUPABASE_KEEP_URL"

echo ""
echo "Catatan: HTTP 401 di Supabase tanpa apikey itu NORMAL (tanda server Cloud hidup & terkunci RLS)."
echo "HTTP 401/403 di OpenWA/Agent juga menandakan layanannya HIDUP."
