"""Runs a separate headless Chromium and kills it when it uses too much memory or time.
usage: guard.py <limit MB> <limit seconds> <node script> [args]"""
import ctypes, os, signal, subprocess, sys, time, glob, tempfile, shutil
lim, secs = float(sys.argv[1]), float(sys.argv[2])
lib = ctypes.CDLL('/usr/lib/libproc.dylib')
def footprint(pid):
    b = (ctypes.c_uint64 * 64)()                       # rusage_info_v4; ri_phys_footprint is the 10th word (after the 16-byte uuid)
    return b[9] / 1e6 if lib.proc_pid_rusage(pid, 4, ctypes.byref(b)) == 0 else 0
names = {}; most = {}
def kind(pid):
    if pid not in names:
        a = subprocess.run(['ps', '-o', 'args=', '-p', str(pid)], capture_output=True, text=True).stdout; names[pid] = a.split('--type=')[1].split()[0] if '--type=' in a else 'main'
    return names[pid]
def group(pg): return [int(p) for p in subprocess.run(['pgrep', '-g', str(pg)], capture_output=True, text=True).stdout.split()]
exe = [p for p in glob.glob(os.path.expanduser('~/Library/Caches/ms-playwright/chromium-*/**/MacOS/*'), recursive=True) if 'Helper' not in p and 'Framework' not in p and os.access(p, os.X_OK)]
prof = tempfile.mkdtemp(dir=os.environ['SCRATCH'])
br = subprocess.Popen([exe[0], '--headless=new', '--remote-debugging-port=9333', '--remote-allow-origins=*', '--use-angle=metal', '--no-first-run', *os.environ.get('FLAGS','').split(), '--no-default-browser-check', '--disable-background-networking', '--user-data-dir=' + prof, '--window-size=960,600', 'about:blank'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
node = subprocess.Popen(['node'] + sys.argv[3:]); t0 = time.time(); peak = 0; n = 0; tick = 0; line = []; pids = []; why = 'finished'
try:
    while node.poll() is None:
        if n % 10 == 0: pids = group(br.pid)
        n += 1; fp = {p: footprint(p) for p in pids}; now = sum(fp.values()); top = max(fp, key=fp.get, default=0); most[kind(top)] = max(most.get(kind(top), 0), fp.get(top, 0))
        for p in pids: k = kind(p); most[k] = max(most.get(k, 0), fp[p])
        peak = max(peak, now); peak = max(peak, now)
        if time.time() - t0 > tick: tick += 0.5; line.append(f'{now:.0f}/{max([fp[p] for p in pids if kind(p)=="gpu-process"] or [0]):.0f}')
        if now > lim: why = f'KILLED at {now:.0f} MB'; break
        if time.time() - t0 > secs: why = 'KILLED: out of time'; break
        time.sleep(0.03)
finally:
    try: os.killpg(br.pid, signal.SIGKILL)
    except ProcessLookupError: pass
    if node.poll() is None: node.kill()
    br.wait(); shutil.rmtree(prof, ignore_errors=True)
print('[guard] most per process, MB:', {k: round(v) for k, v in most.items()}); print('[guard] MB every half second:', ' '.join(line)); print(f'[guard] {why}; peak {peak:.0f} MB over {len(pids)} processes in {time.time()-t0:.0f} s')
