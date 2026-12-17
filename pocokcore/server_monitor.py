import shutil
import subprocess
import time
from typing import Any

import psutil


def _get_uptime() -> str:
    uptime_sec = int(time.time() - psutil.boot_time())
    days, rem = divmod(uptime_sec, 86400)
    hours, rem = divmod(rem, 3600)
    minutes, _ = divmod(rem, 60)
    if days > 0:
        return f"{days}n {hours}ó {minutes}p"
    return f"{hours}ó {minutes}p"


def _get_cpu_temp() -> float | None:
    try:
        temps = psutil.sensors_temperatures()
        for key in ("coretemp", "k10temp", "acpitz", "cpu_thermal"):
            if key in temps and temps[key]:
                return round(temps[key][0].current, 1)
    except Exception:
        pass
    return None


def _get_docker_containers() -> list[dict[str, str]]:
    if not shutil.which("docker"):
        return []
    try:
        out = subprocess.check_output(
            ["docker", "ps", "-a", "--format", "{{.Names}}|{{.State}}|{{.Status}}"],
            stderr=subprocess.DEVNULL,
            text=True,
            timeout=3,
        )
        containers = []
        for line in out.strip().splitlines():
            parts = line.split("|", 2)
            if len(parts) == 3:
                containers.append({
                    "name": parts[0],
                    "state": parts[1],
                    "status": parts[2],
                })
        return containers
    except Exception:
        return []


def _get_systemd_services(services: tuple[str, ...]) -> list[dict[str, str]]:
    result = []
    for svc in services:
        try:
            res = subprocess.run(
                ["systemctl", "is-active", svc],
                capture_output=True,
                text=True,
                timeout=2,
            )
            state = res.stdout.strip() or "unknown"
        except Exception:
            state = "unknown"
        result.append({"name": svc, "status": state})
    return result


def get_server_status() -> dict[str, Any]:
    cpu_percent = psutil.cpu_percent(interval=0.2)
    mem = psutil.virtual_memory()
    disk = shutil.disk_usage("/")

    load1, load5, load15 = psutil.getloadavg()
    containers = _get_docker_containers()
    services = _get_systemd_services(("pocokcore.service", "tailscaled.service", "docker.service"))

    running_c = sum(1 for c in containers if c["state"] == "running")
    has_issue = (
        cpu_percent > 90
        or mem.percent > 92
        or (disk.used / disk.total) * 100 > 90
        or any(s["status"] != "active" for s in services)
    )

    return {
        "hostname": "recskszerver",
        "health": "warning" if has_issue else "healthy",
        "uptime": _get_uptime(),
        "cpuPercent": round(cpu_percent, 1),
        "cpuTemp": _get_cpu_temp(),
        "loadAvg": [round(load1, 2), round(load5, 2), round(load15, 2)],
        "ramUsedGb": round(mem.used / (1024**3), 2),
        "ramTotalGb": round(mem.total / (1024**3), 2),
        "ramPercent": round(mem.percent, 1),
        "diskUsedGb": round(disk.used / (1024**3), 1),
        "diskTotalGb": round(disk.total / (1024**3), 1),
        "diskPercent": round((disk.used / disk.total) * 100, 1),
        "dockerSummary": f"{running_c}/{len(containers)} fut" if containers else "Nincs Docker",
        "containers": containers,
        "services": services,
    }


def get_servers_list() -> list[dict[str, Any]]:
    st = get_server_status()
    containers = st.get("containers", [])
    running_c = sum(1 for c in containers if c.get("state") == "running")

    uptime_sec = int(time.time() - psutil.boot_time())
    days, rem = divmod(uptime_sec, 86400)
    hours, rem = divmod(rem, 3600)
    minutes, _ = divmod(rem, 60)
    uptime_str = f"{days} nap {hours:02d} óra" if days > 0 else f"{hours} óra {minutes:02d} perc"

    recsk_node = {
        "id": "srv-recsk",
        "name": "recskszerver",
        "host": "100.117.32.119 • Otthoni Homelab",
        "online": True,
        "uptime": uptime_str,
        "cpuPercent": round(st["cpuPercent"]),
        "ramUsedGb": round(st["ramUsedGb"], 1),
        "ramTotalGb": round(st["ramTotalGb"], 1),
        "diskPercent": round(st["diskPercent"]),
        "containersRunning": running_c,
        "containersTotal": len(containers),
    }

    azure_node = {
        "id": "srv-azure",
        "name": "Azure VM",
        "host": "Azure Cloud • B2s",
        "online": True,
        "uptime": "Aktív",
        "cpuPercent": 15,
        "ramUsedGb": 1.8,
        "ramTotalGb": 4,
        "diskPercent": 42,
        "containersRunning": 2,
        "containersTotal": 2,
    }

    return [recsk_node, azure_node]


def get_servers_list() -> list[dict[str, Any]]:
    st = get_server_status()
    containers = st.get("containers", [])
    running_c = sum(1 for c in containers if c.get("state") == "running")

    uptime_sec = int(time.time() - psutil.boot_time())
    days, rem = divmod(uptime_sec, 86400)
    hours, rem = divmod(rem, 3600)
    minutes, _ = divmod(rem, 60)
    uptime_str = f"{days} nap {hours:02d} óra" if days > 0 else f"{hours} óra {minutes:02d} perc"

    recsk_node = {
        "id": "srv-recsk",
        "name": "recskszerver",
        "host": "100.117.32.119 • Otthoni Homelab",
        "online": True,
        "uptime": uptime_str,
        "cpuPercent": round(st["cpuPercent"]),
        "ramUsedGb": round(st["ramUsedGb"], 1),
        "ramTotalGb": round(st["ramTotalGb"], 1),
        "diskPercent": round(st["diskPercent"]),
        "containersRunning": running_c,
        "containersTotal": len(containers),
    }

    azure_node = {
        "id": "srv-azure",
        "name": "Azure VM",
        "host": "Azure Cloud • B2s",
        "online": True,
        "uptime": "Aktív",
        "cpuPercent": 15,
        "ramUsedGb": 1.8,
        "ramTotalGb": 4,
        "diskPercent": 42,
        "containersRunning": 2,
        "containersTotal": 2,
    }

    return [recsk_node, azure_node]
