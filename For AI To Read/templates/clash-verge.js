// AI Workflow / Clash Verge Rev. Render with workflow.cjs before installing.
// Apply to ONE trusted subscription. Never publish the generated local copy.
function main(config, profileName) {
  var opt = /*AI_WORKFLOW_OPTIONS*/ null;
  if (!opt) throw new Error("Render the AI Workflow template first.");
  var home = "US-HOME";
  var front = "前置节点";
  var foreign = "🌐 国外流量";
  var ai = opt.residential ? home : front;
  var localListener = "agents-us-home";
  var ipv4lan = ["127.0.0.0/8", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16",
    "169.254.0.0/16", "224.0.0.0/4", "100.64.0.0/10"];
  var ipv6lan = ["::1/128", "fd7a:115c:a1e0::/48", "fc00::/7", "fe80::/10", "ff00::/8"];
  var info = /剩余|到期|流量|官网|套餐|重置|expire|traffic|订阅|失联/i;
  var us = /美国|🇺🇸|\bUS\b|USA|United States|美西|美东|洛杉矶|圣何塞|硅谷|西雅图/i;
  var forbidden = /^(direct|reject|reject-drop|pass|compatible|dns)$/i;
  var proxies = config.proxies || [];
  var groups = config["proxy-groups"] || [];
  var providers = Object.keys(config["proxy-providers"] || {});
  var listeners = config.listeners || [];

  function mergeUnique(a, b) {
    var out = (a || []).slice();
    b.forEach(function (item) { if (out.indexOf(item) < 0) out.push(item); });
    return out;
  }

  // Clash runs the script on the subscription again at every refresh.
  // Treat name conflicts as errors instead of repurposing an unrelated group.
  if (groups.some(function (g) { return [front, foreign, home].indexOf(g.name) >= 0; }) ||
      proxies.some(function (p) { return p && (p.name === front || p.name === foreign); })) {
    throw new Error("A reserved AI Workflow group name is already in use.");
  }
  var namedHome = proxies.filter(function (p) { return p && p.name === home; });
  if (!opt.residential && listeners.some(function (l) { return l && l.proxy === home; })) {
    throw new Error("A listener still targets US-HOME. Review the local merge before disabling residential routing.");
  }
  var airport = proxies.filter(function (p) {
    return p && p.name && p.name !== home && !info.test(p.name) && !forbidden.test(p.type) &&
      !forbidden.test(p.name) && [home, front, foreign].indexOf(p["dialer-proxy"]) < 0;
  }).map(function (p) { return p.name; });
  if (!airport.length && !providers.length) throw new Error("No usable subscription nodes.");
  var usNodes = airport.filter(function (n) { return us.test(n); });
  var firstHop = {
    name: front, type: "fallback", url: "https://www.gstatic.com/generate_204",
    interval: 300, timeout: 5000,
    "empty-fallback": "REJECT",
    "exclude-type": "Direct|Reject|RejectDrop|Compatible|Pass|Dns",
    "exclude-filter": "(?i)^(US-HOME|DIRECT|COMPATIBLE|REJECT|PASS|DNS)$|剩余|到期|流量|官网|套餐|重置|expire|traffic|订阅|失联"
  };
  if (airport.length) firstHop.proxies = usNodes.length ? usNodes : airport.slice();
  var other = { name: foreign, type: "select", proxies: [front].concat(airport),
    "empty-fallback": "REJECT", "exclude-type": firstHop["exclude-type"],
    "exclude-filter": firstHop["exclude-filter"] };
  if (providers.length) {
    firstHop.use = providers;
    other.use = providers;
  }
  config["proxy-groups"] = [firstHop, other].concat(groups);

  if (opt.residential) {
    if (opt.useLocalNode ? namedHome.length !== 1 : namedHome.length !== 0) {
      throw new Error("Expected exactly one trusted local US-HOME source.");
    }
    var node = opt.useLocalNode ? namedHome[0] : opt.node;
    if (!node || ["socks5", "http"].indexOf(node.type) < 0 || !node.server ||
        !(node.port > 0 && node.port <= 65535) || Math.floor(node.port) !== Number(node.port)) {
      throw new Error("Missing or invalid residential proxy. No automatic fallback.");
    }
    if (listeners.some(function (l) { return l.name === localListener || Number(l.port) === opt.aiPort; })) {
      throw new Error("Dedicated listener name or port already in use.");
    }
    if (node["skip-cert-verify"]) {
      throw new Error("Residential proxy certificate verification must remain enabled.");
    }
    var hop = Object.assign({}, node, { name: home, udp: false, "ip-version": "ipv4", "dialer-proxy": front });
    config.proxies = proxies.filter(function (p) { return p && p.name !== home; }).concat([hop]);
    config.listeners = listeners.concat([{
      name: localListener, type: "mixed", listen: "127.0.0.1", port: opt.aiPort, udp: false, proxy: home
    }]);
  }

  config.mode = "rule";
  config["find-process-mode"] = "strict";
  if (config["geo-auto-update"] == null) config["geo-auto-update"] = true;
  if (config["geo-update-interval"] == null) config["geo-update-interval"] = 24;
  config.sniffer = Object.assign({}, config.sniffer || {}, {
    enable: true, "force-dns-mapping": true, "parse-pure-ip": true, "override-destination": true,
    sniff: { HTTP: { ports: [80, "8080-8880"], "override-destination": true },
      TLS: { ports: [443, 8443] }, QUIC: { ports: [443, 8443] } },
    "skip-domain": mergeUnique((config.sniffer || {})["skip-domain"], ["+.push.apple.com"])
  });

  var rules = ["DOMAIN,localhost,DIRECT", "DOMAIN-SUFFIX,local,DIRECT",
    "DOMAIN-SUFFIX,lan,DIRECT", "DOMAIN-SUFFIX,ts.net,DIRECT"];
  ipv4lan.forEach(function (cidr) { rules.push("IP-CIDR," + cidr + ",DIRECT,no-resolve"); });
  ipv6lan.forEach(function (cidr) { rules.push("IP-CIDR6," + cidr + ",DIRECT,no-resolve"); });
  ["tailscaled", "tailscaled.exe", "Tailscale", "Tailscale.exe"].forEach(function (p) {
    rules.push("PROCESS-NAME," + p + ",DIRECT");
  });

  // The residential hop is TCP-only. Reject matching UDP before Mihomo can
  // fall through to another route, without blocking QUIC for unrelated sites.
  function routeAI(matches) {
    if (opt.residential) {
      rules.push("AND,((NETWORK,UDP),(OR,((" + matches.join("),(") + ")))),REJECT");
    }
    matches.forEach(function (s) { rules.push(s + "," + ai); });
  }
  var services = ["GEOSITE,anthropic", "GEOSITE,openai", "GEOSITE,xai", "GEOSITE,google-gemini"];
  ["openai.com", "chatgpt.com", "oaistatic.com", "oaiusercontent.com", "anthropic.com",
    "claude.ai", "claude.com", "grok.com", "x.ai", "antigravity.google", "antigravity.google.com",
    "antigravity.googleapis.com", "cloudcode-pa.googleapis.com", "daily-cloudcode-pa.googleapis.com",
    "generativelanguage.googleapis.com", "gemini.google.com"].forEach(function (domain) {
    services.push("DOMAIN-SUFFIX," + domain);
  });
  routeAI(services);
  // Published Anthropic inbound ranges. Only match actual IP destinations here.
  ["IP-CIDR,160.79.104.0/23", "IP-CIDR,153.61.224.0/22", "IP-CIDR6,2607:6bc0::/48"].forEach(function (s) {
    if (opt.residential) rules.push("AND,((NETWORK,UDP),(" + s + ",no-resolve)),REJECT");
    rules.push(s + "," + ai + ",no-resolve");
  });
  // Recognize domestic domains and literal addresses before falling back to
  // the client process. Avoid a DNS lookup for every overseas destination.
  rules.push("GEOSITE,steam@cn,DIRECT", "GEOSITE,cn,DIRECT", "GEOIP,CN,DIRECT,no-resolve");
  var processes = [];
  ["codex", "claude", "grok", "grok-native", "agy"].forEach(function (p) {
    processes.push("PROCESS-NAME," + p, "PROCESS-NAME," + p + ".exe");
  });
  routeAI(processes);
  rules.push("GEOSITE,geolocation-!cn," + foreign, "GEOIP,CN,DIRECT", "MATCH," + foreign);
  config.rules = rules;

  var oldDNS = config.dns || {};
  // Preserve an isolated guest pool, but never let a subscription take over
  // LAN, Tailnet or public addresses as synthetic destinations.
  var pool = oldDNS["fake-ip-range"] == null ? "198.18.0.1/16" : oldDNS["fake-ip-range"];
  if (typeof pool !== "string" ||
      !/^198\.(18|19)\.(\d{1,3})\.(\d{1,3})\/(1[5-9]|2\d|30)$/.test(pool) ||
      pool.split("/")[0].split(".").some(function (n) { return Number(n) > 255 || String(Number(n)) !== n; })) {
    throw new Error("Check the fake-IP pool. Use an available IPv4 subnet within 198.18.0.0/15.");
  }
  var oldPolicy = oldDNS["nameserver-policy"] || {};
  var dnsPolicy = Object.assign({}, oldPolicy, {
    "geosite:geolocation-!cn": ["https://1.1.1.1/dns-query#" + front]
  });
  if (opt.tailnet) dnsPolicy["+.ts.net"] = "100.100.100.100";
  var exclude = ["*.lan", "*.local", "+.ts.net", "+.msftconnecttest.com", "+.msftncsi.com",
    "time.*.com", "+.ntp.org", "+.stun.*.*"];
  if (oldDNS["fake-ip-filter-mode"] === "rule") {
    exclude = ["DOMAIN-SUFFIX,ts.net,real-ip", "DOMAIN-SUFFIX,local,real-ip",
      "DOMAIN-SUFFIX,lan,real-ip"].concat(oldDNS["fake-ip-filter"] || []);
  } else if (oldDNS["fake-ip-filter-mode"] === "whitelist") {
    throw new Error("Merge the local DNS exceptions into this whitelist before activating.");
  } else {
    exclude = mergeUnique(oldDNS["fake-ip-filter"], exclude);
  }
  config.dns = Object.assign({}, oldDNS, {
    enable: true, ipv6: false, "enhanced-mode": "fake-ip",
    "fake-ip-range": pool,
    "fake-ip-filter": exclude, "default-nameserver": ["223.5.5.5", "119.29.29.29"],
    "proxy-server-nameserver": ["https://223.5.5.5/dns-query"],
    nameserver: ["https://223.5.5.5/dns-query", "https://doh.pub/dns-query"],
    "nameserver-policy": dnsPolicy
  });
  var tun = config.tun || {};
  config.tun = Object.assign({}, tun, {
    "route-exclude-address": mergeUnique(tun["route-exclude-address"], [
      "192.168.0.0/16", "10.0.0.0/8", "172.16.0.0/12", "100.64.0.0/10", "fd7a:115c:a1e0::/48"
    ])
  });
  return config;
}
