# The PCBB network security lab

This guide builds a small private network on your own laptop, in VMware, and runs the normal PCBB inside it. It is the same PCBB that is live in the cloud. Nothing is weakened and no flaw is added.

The lab shows **defence**: a firewall, HTTPS, separate networks, login limits and a monitoring server. For each protection there is a check you run and a screenshot you take for the report.

> **Rules of the lab.** Everything here happens on virtual machines that you own, on a network that has no way out except the firewall. Never aim any test at the live PCBB site on AWS, at your university network, or at anything that is not yours. All data is fake.

**What this guide does not contain.** It has no step-by-step attack instructions. Each check below is something an ordinary person or a network owner does (opening a page, typing a wrong password, asking "is this door open?"). If your course asks for specific attack exercises, take the steps from your course lab sheets, and run them only against the VMs of this lab. The "what to watch" column tells you where the defence will show up when you do.

## 1. The picture

```
                     Your laptop (64 GB), VMware Workstation
 Internet
    |
 [VMware NAT, VMnet8]              used only to download updates and images
    |
 +--------------------+
 |  FW  (pfSense)     |            the only door between all networks
 +--------------------+
    |          |           |              |
 SERVERS     STAFF       MGMT           OUTSIDE
 VMnet10     VMnet11     VMnet12        VMnet13
 10.10.10.0  10.10.20.0  10.10.40.0     10.10.30.0
    |          |           |              |
 PCBB        STAFF-1     MONITOR        TESTER
 (Ubuntu     STAFF-2     (Wazuh)        (stands for a
  server)    (hospital,  ADMIN           stranger on
              blood bank) (browser)      the internet)
```

Why four networks: a hospital's office PCs, its servers and the people who manage them should not sit in one room. Each network is a room, and the firewall decides which doors exist. This is called **segmentation**.

## 2. The machines

| VM | Job | System | Memory | CPU | Disk | Address |
| --- | --- | --- | --- | --- | --- | --- |
| FW | Firewall, DHCP, DNS | pfSense CE | 1 GB | 1 | 16 GB | .1 on every network |
| PCBB | The blood bank app | Ubuntu Server 24.04 | 4 GB | 2 | 40 GB | 10.10.10.10 |
| MONITOR | Collects logs, raises alerts | Ubuntu Server 24.04 + Wazuh | 8 GB | 4 | 60 GB | 10.10.40.10 |
| STAFF-1 | Hospital staff PC | Ubuntu Desktop 24.04 | 4 GB | 2 | 30 GB | 10.10.20.x (DHCP) |
| STAFF-2 | Blood bank staff PC | Ubuntu Desktop 24.04 | 4 GB | 2 | 30 GB | 10.10.20.x (DHCP) |
| TESTER | An outsider | Ubuntu Desktop 24.04 | 4 GB | 2 | 30 GB | 10.10.30.x (DHCP) |
| ADMIN | The administrator's PC: a browser for the firewall and Wazuh screens | Ubuntu Desktop 24.04 | 4 GB | 2 | 30 GB | 10.10.40.20 |

Total: about 29 GB of memory, so a 64 GB laptop runs all seven with room to spare. STAFF-2 is optional. You need about 200 GB of free disk.

MONITOR is a server with no desktop, and your own Windows cannot reach the lab networks. ADMIN is there so that you have a browser on MGMT.

Downloads (all free): [pfSense CE](https://www.pfsense.org/download/), [Ubuntu Server and Desktop 24.04](https://ubuntu.com/download).

## 3. Make the four private networks in VMware

1. Open **Edit > Virtual Network Editor**, then **Change Settings** (needs administrator).
2. Choose **Add Network** four times: VMnet10, VMnet11, VMnet12, VMnet13.
3. For each one choose **Host-only**, set the subnet from the picture (mask 255.255.255.0), and **untick** both "Use local DHCP service" and "Connect a host virtual adapter".

Unticking the host adapter matters: it means even your own Windows cannot reach these networks. The firewall VM is the only way in or out. Leave VMnet8 (NAT) as it is.

Screenshot: `NS-40-vmware-virtual-networks.png` (the editor showing the four networks).

## 4. The firewall (FW)

1. Create a VM (Other > FreeBSD 14 64-bit), attach the pfSense image, and give it **five network adapters** in this order: NAT (VMnet8), VMnet10, VMnet11, VMnet12, VMnet13.
2. Install pfSense with the defaults. At the console, assign the interfaces: the first is WAN, then LAN, OPT1, OPT2, OPT3.
3. Use console option 2 to give LAN the address 10.10.10.1/24. The other networks are set in the web screen.
4. pfSense is managed from a browser. Build the ADMIN VM first, put it on VMnet10 for a moment, and open `https://10.10.10.1` (user `admin`, password `pfsense`). **Change the password at once.** When MGMT has its address (next step), move ADMIN to VMnet12 with the fixed address 10.10.40.20/24, gateway and DNS 10.10.40.1, and use `https://10.10.40.1` from then on.
5. In **Interfaces**, enable and name them:

| Interface | Name | Address |
| --- | --- | --- |
| WAN | WAN | DHCP (from VMware NAT) |
| LAN | SERVERS | 10.10.10.1/24 |
| OPT1 | STAFF | 10.10.20.1/24 |
| OPT2 | MGMT | 10.10.40.1/24 |
| OPT3 | OUTSIDE | 10.10.30.1/24 |

6. **Services > DHCP Server:** turn it on for STAFF (10.10.20.100 to .199) and OUTSIDE (10.10.30.100 to .199). Servers get fixed addresses.
7. **Services > DNS Resolver > Host Overrides:** add host `pcbb`, domain `lab`, address `10.10.10.10`. Now every lab machine can find the site as `pcbb.lab`.

### The rules

pfSense blocks everything that no rule allows. Add these in **Firewall > Rules**, one tab per network. Tick **Log** on every block rule so that blocked attempts appear in the log.

| On | Allow or block | From | To | Port | Why |
| --- | --- | --- | --- | --- | --- |
| STAFF | Allow | STAFF net | 10.10.10.10 | TCP 80, 443 | Staff use the app |
| STAFF | Allow | STAFF net | STAFF address | UDP/TCP 53 | DNS |
| STAFF | Allow | STAFF net | 10.10.40.10 | TCP 1514, 1515 | Log agent to the monitor |
| STAFF | Block + log | STAFF net | any | any | Everything else, including the database and SSH |
| OUTSIDE | Allow | OUTSIDE net | 10.10.10.10 | TCP 80, 443 | The public may open the site |
| OUTSIDE | Allow | OUTSIDE net | OUTSIDE address | UDP/TCP 53 | DNS |
| OUTSIDE | Block + log | OUTSIDE net | any | any | An outsider gets the web page and nothing else |
| SERVERS | Allow | 10.10.10.10 | 10.10.40.10 | TCP 1514, 1515 | Log agent to the monitor |
| SERVERS | Block + log | SERVERS net | STAFF, MGMT, OUTSIDE nets | any | A server never starts a connection into the other rooms |
| SERVERS | Allow | SERVERS net | any | TCP 80, 443, UDP/TCP 53 | Updates and container images from the internet |
| MGMT | Allow | MGMT net | any | any | The administrator's network |

Also remove the default "allow LAN to any" rule on SERVERS, and in **System > Advanced > Admin Access** note that the firewall's own web screen should only be used from MGMT.

Screenshots: `NS-41-firewall-interfaces.png`, `NS-42-firewall-rules-staff.png`, `NS-43-firewall-rules-outside.png`, `NS-44-firewall-rules-servers.png`.

## 5. PCBB on the Ubuntu server

1. Create the VM on **VMnet10**, install Ubuntu Server 24.04, tick "Install OpenSSH server". Give it the fixed address 10.10.10.10/24, gateway and DNS 10.10.10.1.
2. Log in and run:

```bash
sudo apt-get update && sudo apt-get install -y git
sudo git clone https://github.com/ALijatt1149097/pcbb-blood-bank.git /opt/pcbb/app
sudo bash /opt/pcbb/app/lab/install-pcbb.sh
```

It takes about five minutes. It installs Docker, downloads the same tested images the cloud runs, creates random secrets on the VM, loads the fake demo data, switches on HTTPS with a certificate made inside the lab, and turns on the VM's own firewall (ports 80 and 443 for everyone, SSH from MGMT only).

3. The script ends with a command that runs the project's own end-to-end check. Run it. Every line should say `ok`.

Screenshot: `NS-45-pcbb-installed-checks-pass.png`.

What you have now is **defence in depth**, several layers that each work alone:

| Layer | What it does |
| --- | --- |
| Lab firewall (FW) | Only ports 80 and 443 reach the server from STAFF and OUTSIDE |
| Server firewall (ufw) | The same rule again on the VM, in case FW is set up wrongly |
| Caddy | HTTPS only, plain HTTP is sent on to HTTPS |
| Container networks | The database has no port on the VM at all. Only the API can talk to it |
| The app | Roles, login limits, encrypted personal data, activity log |

## 6. Staff PCs and the tester

1. Create STAFF-1 (and STAFF-2) on **VMnet11** and TESTER on **VMnet13**, with Ubuntu Desktop. They get their address from the firewall.
2. On the staff PCs, trust the lab's certificate, the way a real hospital's IT team installs the organisation's certificate. Copy `/opt/pcbb/pcbb-lab-ca.crt` from the PCBB VM (a USB image or VMware shared folder works), then in Firefox: **Settings > Privacy & Security > Certificates > View Certificates > Authorities > Import**, and tick "Trust this CA to identify websites".
3. Open `https://pcbb.lab` and sign in with a demo account from the main README (`hospital@pcbb.test` on STAFF-1, `bank@pcbb.test` on STAFF-2). The password is on the server: `sudo grep SEED_PASSWORD /opt/pcbb/.env`.
4. Do **not** import the certificate on TESTER. An outsider has no reason to trust it, and the browser warning there is one of your screenshots.

Screenshot: `NS-46-staff-pc-padlock.png` (the padlock and certificate details on a staff PC).

## 7. The monitoring server (MONITOR)

Wazuh is a free, open monitoring system. Agents on the other machines send it their logs, and it raises alerts.

1. Create the VM on **VMnet12** with Ubuntu Server 24.04, address 10.10.40.10/24, gateway and DNS 10.10.40.1.
2. Install Wazuh **4.14** with the single-machine installer:

```bash
curl -sO https://packages.wazuh.com/4.14/wazuh-install.sh
sudo bash ./wazuh-install.sh -a
sudo mv wazuh-install-files.tar /root/
```

   Write down the admin password it prints at the end. If you lose it: `sudo tar -xOf /root/wazuh-install-files.tar wazuh-install-files/wazuh-passwords.txt`.

   > **Use 4.x, not 5.** The "current" quickstart on the Wazuh site now installs Wazuh 5, which was rebuilt: it has no `/var/ossec`, no `local_rules.xml` and no `wazuh-logtest`, so steps 5 to 7 below do not work on it. This lab was built and tested on 4.14.12.

3. Open `https://10.10.40.10` from the browser on ADMIN.
4. Put the agent on PCBB and on each staff PC. The agent must be the **same version as the server** (a newer agent is refused). The staff network has no way to the internet, so download the package once on MONITOR and carry it to each machine (a VMware shared folder or USB image works):

```bash
# on MONITOR; use the version that "dpkg -l wazuh-manager" shows
curl -O https://packages.wazuh.com/4.x/apt/pool/main/w/wazuh-agent/wazuh-agent_4.14.12-1_amd64.deb

# on PCBB and on each staff PC
sudo WAZUH_MANAGER=10.10.40.10 dpkg -i wazuh-agent_4.14.12-1_amd64.deb
sudo apt-mark hold wazuh-agent
sudo systemctl enable --now wazuh-agent
```

   On MONITOR, `sudo /var/ossec/bin/agent_control -l` lists the agents. Each should say `Active` after a minute.
5. Send the firewall's log to it as well. In pfSense: **Status > System Logs > Settings**, log message format **BSD (RFC 3164)**, then under **Remote Logging** choose source address MGMT, server `10.10.40.10:514`, and tick "Everything". On MONITOR, add this inside `/var/ossec/etc/ossec.conf` (inside `<ossec_config>`, next to the `<remote>` block that is already there):

```xml
<remote>
  <connection>syslog</connection>
  <port>514</port>
  <protocol>udp</protocol>
  <allowed-ips>10.10.40.1</allowed-ips>
</remote>
```

   pfSense 2.9 sends its lines without a host name, so Wazuh's built-in pfSense and Suricata decoders do not recognise them. Two small files in this repo read the lines as they really arrive and turn them into alerts. Copy them to MONITOR and restart:

```bash
sudo install -o wazuh -g wazuh -m 660 lab/wazuh/pcbb_fw_decoders.xml /var/ossec/etc/decoders/
sudo install -o wazuh -g wazuh -m 660 lab/wazuh/pcbb_fw_rules.xml /var/ossec/etc/rules/
sudo systemctl restart wazuh-manager
```

   | Rule | Level | Alert |
   | --- | --- | --- |
   | 100111 | 4 | Firewall: a connection was blocked |
   | 100112 | 10 | Firewall: many blocked connections from one address |
   | 100120 | 6 | Suricata on the firewall: (the name of the Suricata rule) |

6. So that sign-ins to PCBB are watched too, on the PCBB VM add this inside `/var/ossec/etc/ossec.conf` and restart the agent (`sudo systemctl restart wazuh-agent`). It reads the logs of the PCBB containers:

```xml
<localfile>
  <log_format>json</log_format>
  <location>/var/lib/docker/containers/*/*-json.log</location>
</localfile>
```

7. Wazuh now receives every line the PCBB web server writes, but a line is not yet an alert. Teach it what a refused sign-in looks like. On MONITOR, add this to `/var/ossec/etc/rules/local_rules.xml` and restart with `sudo systemctl restart wazuh-manager`:

```xml
<group name="pcbb,">
  <!-- One sign-in was refused (wrong email or password). -->
  <rule id="100100" level="5">
    <decoded_as>json</decoded_as>
    <field name="log">/api/auth/login</field>
    <field name="log">"status":401</field>
    <description>PCBB: a sign-in was refused</description>
  </rule>
  <!-- Eight of them inside two minutes: someone is guessing. -->
  <rule id="100101" level="10" frequency="8" timeframe="120">
    <if_matched_sid>100100</if_matched_sid>
    <description>PCBB: many refused sign-ins in a short time</description>
  </rule>
  <!-- PCBB's own limit stepped in and is turning requests away. -->
  <rule id="100102" level="10">
    <decoded_as>json</decoded_as>
    <field name="log">/api/auth/</field>
    <field name="log">"status":429</field>
    <description>PCBB: the sign-in limit is refusing requests</description>
  </rule>
</group>
```

   To see that a rule fires before you rely on it: type one wrong password on a staff PC, copy the newest line that mentions `/api/auth/login` from `sudo docker logs pcbb-caddy-1`, and paste it into `sudo /var/ossec/bin/wazuh-logtest` on MONITOR. If it does not name rule 100100, compare the line with the two `<field>` texts above and adjust them to what the line really says.

Screenshot: `NS-47-monitor-agents-connected.png` (the agents list, all green).

### A second pair of eyes on the firewall (Suricata)

The firewall rules only look at addresses and ports. Suricata is a free **intrusion detection system**: it also looks at the pattern of the traffic passing through and raises an alert when it matches a known sign of trouble.

1. In pfSense: **System > Package Manager > Available Packages**, install **suricata**.
2. **Services > Suricata > Global Settings:** tick "Install ETOpen Emerging Threats rules", save, then **Updates > Update** to download them.
3. **Interfaces > Add:** choose OUTSIDE, tick "Send Alerts to System Log", save. On its **Categories** tab tick `emerging-scan` and `emerging-policy` to begin with. Start the interface (the green arrow). Do the same for STAFF.
4. Leave "Block Offenders" off. In a lab you want to see the alert, not lose your own test machine.

Because alerts go to the system log, and the system log already goes to MONITOR, they appear in Wazuh too, as rule 100120.

One honest limit to write in the report: the traffic to PCBB is encrypted, so Suricata sees who connects, how often and in what pattern, but not the pages inside. What happens inside is covered by PCBB's own checks and its log, which is why the three rules above exist.

Screenshot: `NS-62-suricata-running.png` (the Suricata interfaces list, both running).

## 8. The checks: one per protection

Run each check, take the screenshot, and write two sentences in the report: what the protection is, and what the picture proves.

| # | Protection | Check | What you should see | Screenshot |
| --- | --- | --- | --- | --- |
| 1 | Segmentation | On STAFF-1: `nc -zv -w 3 10.10.10.10 5432` (the database port) and `nc -zv -w 3 10.10.10.10 22` (SSH) | Both time out. Then in pfSense **Status > System Logs > Firewall** the two blocked lines appear with STAFF-1's address | `NS-48-staff-cannot-reach-database.png`, `NS-49-firewall-log-blocked.png` |
| 2 | Segmentation | On TESTER: open `https://pcbb.lab`, then `nc -zv -w 3 10.10.20.100 22` and `nc -zv -w 3 10.10.40.10 443` | The site opens. The staff and management networks do not answer | `NS-50-outsider-gets-the-site-only.png` |
| 3 | Server firewall | On PCBB: `sudo ufw status verbose` and `sudo ss -tlnp` | Only 22, 80 and 443 listen. No 5432: the database has no door on the VM | `NS-51-server-open-ports.png` |
| 4 | HTTPS | On STAFF-1: `curl -sI http://pcbb.lab` | `308 Permanent Redirect` to `https://`. Plain HTTP is never served | `NS-52-http-sent-to-https.png` |
| 5 | HTTPS | On STAFF-1: `curl -sI --cacert pcbb-lab-ca.crt https://pcbb.lab` | `strict-transport-security`, `content-security-policy`, `x-frame-options: DENY`, `x-content-type-options: nosniff`, and no `server:` line | `NS-53-security-headers.png` |
| 6 | HTTPS | On TESTER (which does not trust the lab certificate): open `https://pcbb.lab` | The browser warns that it cannot confirm who the site is. That warning is what protects a person from a fake copy of the site | `NS-54-untrusted-certificate-warning.png` |
| 7 | Encryption on the wire | On PCBB: `sudo tcpdump -i any -A -c 40 port 443` while you sign in from STAFF-1 | Unreadable bytes. No email, no password, no CNIC in the capture | `NS-55-traffic-is-encrypted.png` |
| 8 | Login limit | On STAFF-1, at the sign-in page, type a wrong password for `donor@pcbb.test` eleven times | After ten tries: "Too many sign-in attempts. Try again in a few minutes". The right password is refused too until the 15 minutes pass | `NS-56-login-limit.png` |
| 9 | Activity log | Sign in as `auditor@pcbb.test`, open **Activity log**, filter on refused and failed | The failed sign-ins from check 8, with the time and STAFF-1's address | `NS-57-activity-log-failed-sign-ins.png` |
| 10 | Monitoring | On MONITOR's dashboard, open the events of the PCBB agent and of the firewall after checks 1, 2 and 8 | "Firewall: a connection was blocked" with the source and the port, and the alerts "PCBB: many refused sign-ins in a short time" and "PCBB: the sign-in limit is refusing requests", with time and source. In the dashboard search for `rule.groups: pcbb` | `NS-58-monitor-alerts.png` |
| 11 | Roles | Sign in as `hospital@pcbb.test` and paste the address of another hospital's request (the main README explains how the demo data is laid out) | "Not found". A hospital sees only its own requests | already taken: `NS-01`, `NS-04` |
| 12 | Encrypted personal data | On PCBB: `sudo docker exec pcbb-db-1 psql -U pcbb -d pcbb -c 'select * from "Donor" limit 3'` | CNIC, phone and address are unreadable text. Someone who steals the database file still cannot read them | `NS-59-database-pii-encrypted.png` |
| 13 | Least privilege | On PCBB: `sudo docker inspect pcbb-api-1 --format '{{.HostConfig.CapDrop}} {{.HostConfig.SecurityOpt}} {{.HostConfig.ReadonlyRootfs}}'` and `sudo docker network inspect pcbb_data --format '{{.Internal}}'` | All special permissions dropped, and the data network is internal (no internet) | `NS-60-container-lockdown.png` |
| 14 | Backups | On PCBB: `sudo /opt/pcbb/app/infra/prod/backup.sh` then `sudo ls -l /opt/pcbb/backups` | A fresh backup file. Recovery is the last line of defence | `NS-61-backup-made.png` |
| 15 | Intrusion detection | After checks 1 and 2, in pfSense open **Services > Suricata > Alerts** and pick OUTSIDE | Alerts for the unusual connection attempts from TESTER, if a rule matched them. The same lines reach MONITOR | `NS-63-suricata-alerts.png` |

If the table name in check 12 differs, list the tables with `\dt` first.

### If your course asks for attack exercises

Take the steps from your course lab sheets and run them from TESTER, against 10.10.10.10 only. This table says which defence answers each kind of exercise and where to look for the evidence.

| Kind of exercise | The defence in this lab | Where it shows |
| --- | --- | --- |
| Finding open ports and services | Firewall rules, ufw, no version banners, Suricata | pfSense firewall log, Suricata alerts, MONITOR |
| Listening to traffic on the network | HTTPS everywhere, HSTS | The capture shows only encrypted bytes |
| Pretending to be the site | The certificate, trusted only on staff PCs | The browser warning |
| Guessing passwords | Ten tries per address in 15 minutes, five identity checks per CNIC in an hour | Sign-in page message, Activity log, MONITOR |
| Tampering with input in forms and addresses | Server-side checks of every input, database queries that never mix data with commands (Prisma), roles checked on the server | The app's error message, Activity log |
| Flooding the server | Request limits, container memory and process limits | `docker stats`, MONITOR |
| Moving from one machine to another | Segmentation, internal container networks | pfSense firewall log |

## 9. Looking after the lab

- **Snapshots.** When everything works, shut each VM down and take a VMware snapshot called "clean". Go back to it whenever a VM gets into a strange state.
- **Starting.** Start FW first, then PCBB and MONITOR, then the PCs. PCBB starts its containers by itself.
- **Clocks.** The lab networks have no time server. If your laptop is not on UTC, add the line `rtc.diffFromUTC = "0"` to each Ubuntu VM's `.vmx` file while it is off, or its clock runs hours ahead and the times in Wazuh do not match. After a suspend, check `date` on FW and set it again if it fell behind.
- **Downloads that fail with "403 Forbidden".** Some networks refuse package downloads over plain HTTP. In `/etc/apt/sources.list.d/ubuntu.sources` change both `http://` addresses to `https://` and run `sudo apt-get update` again.
- **Updating PCBB in the lab** to the newest version on GitHub: `sudo /opt/pcbb/app/infra/prod/deploy.sh latest` on the PCBB VM.
- **Closing the way out.** After everything is installed you can disable the SERVERS "updates" rule on the firewall. Then the lab has no connection to the internet at all.

## Words you will meet

| Word | Meaning |
| --- | --- |
| Firewall | A guard between networks that lets through only the connections a rule allows |
| Segmentation | Splitting one network into several, so that a problem in one cannot spread to the others |
| DMZ | A network for servers the public may reach, kept apart from the office network. SERVERS is the DMZ here |
| HTTPS / TLS | Encryption between browser and site, plus proof of who the site is |
| Certificate authority (CA) | Whoever vouches for a site's certificate. In the lab, Caddy is its own CA |
| HSTS | A header telling the browser to use only HTTPS for this site from now on |
| IDS | Intrusion detection system: watches traffic and raises an alert on suspicious patterns. Suricata is one |
| SIEM | A system that collects logs from many machines and raises alerts. Wazuh is one |
| Agent | A small program on each machine that sends its logs to the SIEM |
| Defence in depth | Several independent layers, so that one failing layer is not the end |
| Least privilege | Giving each program and person only the permissions they need |
