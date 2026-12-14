'use strict';
'require view';
'require fs';
'require ui';

return view.extend({
	ctl: '/usr/sbin/fsharectl',

	load: function () {
		return Promise.all([
			L.resolveDefault(fs.exec(this.ctl, ['smb', 'status']), { stdout: '' }),
			L.resolveDefault(fs.exec(this.ctl, ['webdav']), { stdout: '' }),
			L.resolveDefault(fs.exec(this.ctl, ['backup', 'status']), { stdout: '' }),
			L.resolveDefault(fs.exec(this.ctl, ['backup', 'croninfo']), { stdout: '' }),
			L.resolveDefault(fs.exec(this.ctl, ['month', 'status']), { stdout: '' }),
			L.resolveDefault(fs.exec(this.ctl, ['month', 'croninfo']), { stdout: '' })
		]);
	},

	execCmd: function (args) {
		return fs.exec(this.ctl, args).then(function (r) {
			return (r && r.stdout || '').trim();
		});
	},

	render: function (data) {
		var self = this;
		var smb = String(data[0].stdout || '').trim().split('|');
		var dav = String(data[1].stdout || '').trim().split('|');
		var bk = {};
		try { bk = JSON.parse(String(data[2].stdout || '{}').trim() || '{}'); } catch (e) { bk = {}; }
		var cron = String(data[3].stdout || '').trim();
		var mo = {};
		try { mo = JSON.parse(String(data[4].stdout || '{}').trim() || '{}'); } catch (e) { mo = {}; }
		var moCron = String(data[5].stdout || '').trim();

		var smbRunning = smb[1] === '1';
		var smbPort = smb[2] === '1';
		var smbPath = smb[3] || '/srv/media';
		var smbUser = smb[4] || 'share';
		var smbBoot = smb[5] === '1';

		function badge(ok, tOn, tOff) {
			return E('span', { 'class': ok ? 'ifacebadge' : 'ifacebadge',
				style: 'padding:2px 8px;border-radius:10px;font-size:12px;color:#fff;background:' + (ok ? '#2e7d32' : '#b71c1c') },
				ok ? tOn : tOff);
		}

		var smbRows = E('table', { 'class': 'table' }, [
			E('tr', { 'class': 'tr table-titles' }, [E('th', { 'class': 'th' }, _('项目')), E('th', { 'class': 'th' }, _('值'))]),
			E('tr', { 'class': 'tr' }, [E('td', { 'class': 'td' }, _('运行状态')), E('td', { 'class': 'td' }, badge(smbRunning, _('运行中'), _('已停止')))]),
			E('tr', { 'class': 'tr' }, [E('td', { 'class': 'td' }, _('端口')), E('td', { 'class': 'td' }, badge(smbPort, '445 监听中', _('未监听')))]),
			E('tr', { 'class': 'tr' }, [E('td', { 'class': 'td' }, _('共享目录')), E('td', { 'class': 'td' }, smbPath)]),
			E('tr', { 'class': 'tr' }, [E('td', { 'class': 'td' }, _('访问账号')), E('td', { 'class': 'td' }, smbUser)]),
			E('tr', { 'class': 'tr' }, [E('td', { 'class': 'td' }, _('开机自启')), E('td', { 'class': 'td' }, badge(smbBoot, _('已开启'), _('已关闭')))]),
			E('tr', { 'class': 'tr' }, [E('td', { 'class': 'td' }, _('Windows 访问')), E('td', { 'class': 'td' }, '\\\\192.168.100.1\\media')]),
			E('tr', { 'class': 'tr' }, [E('td', { 'class': 'td' }, _('macOS 访问')), E('td', { 'class': 'td' }, 'smb://192.168.100.1/media')]),
			E('tr', { 'class': 'tr' }, [E('td', { 'class': 'td' }, _('Linux 访问')), E('td', { 'class': 'td' }, _('图形界面：文件管理器地址栏输入 smb://192.168.100.1/media ；命令行挂载见下方说明'))]),
			E('tr', { 'class': 'tr' }, [E('td', { 'class': 'td' }, _('Android 访问')), E('td', { 'class': 'td' }, _('文件管理器（如「文件」「MT管理器」「Solid Explorer」）→ 网络/SMB → 服务器填 192.168.100.1 → 共享名 media'))]),
			E('tr', { 'class': 'tr' }, [E('td', { 'class': 'td' }, _('iOS / iPadOS')), E('td', { 'class': 'td' }, 'smb://192.168.100.1/media')]),
		]);

		function refresh() { location.reload(); }

		var smbBtns = E('div', { 'class': 'cbi-page-actions', style: 'margin:10px 0 0' }, [
			E('button', { 'class': 'btn cbi-button cbi-button-apply', click: ui.createHandlerFn(this, function () {
				return self.execCmd(['smb', 'restart']).then(function () { ui.addNotification(null, E('p', {}, _('已重启 SMB 服务'))); refresh(); });
			}) }, _('重启服务')),
			E('button', { 'class': 'btn cbi-button', click: ui.createHandlerFn(this, function () {
				return self.execCmd(['smb', smbRunning ? 'stop' : 'start']).then(function () { refresh(); });
			}) }, smbRunning ? _('停止服务') : _('启动服务')),
			E('button', { 'class': 'btn cbi-button', click: ui.createHandlerFn(this, function () {
				return self.execCmd(['smb', 'boot', smbBoot ? '0' : '1']).then(function () { refresh(); });
			}) }, smbBoot ? _('取消开机自启') : _('设为开机自启'))
		]);

		var smbPathInput = E('input', { 'class': 'cbi-input-text', value: smbPath, style: 'width:100%' });
		var smbPassInput = E('input', { 'class': 'cbi-input-password', type: 'password', placeholder: _('至少 4 位'), style: 'width:100%' });
		var smbMsg = E('span', { style: 'color:#2e7d32;font-size:13px' }, '');

		var smbForms = E('div', {}, [
			E('div', { 'class': 'cbi-value' }, [
				E('label', { 'class': 'cbi-value-title' }, _('共享目录')),
				E('div', { 'class': 'cbi-value-field' }, [
					smbPathInput,
					E('button', { 'class': 'btn cbi-button cbi-button-apply', style: 'margin-top:8px', click: ui.createHandlerFn(this, function () {
						var v = smbPathInput.value.trim();
						return self.execCmd(['smb', 'path', v]).then(function (out) {
							smbMsg.textContent = out; refresh();
						});
					}) }, _('保存目录'))
				])
			]),
			E('div', { 'class': 'cbi-value' }, [
				E('label', { 'class': 'cbi-value-title' }, _('SMB 账号')),
				E('div', { 'class': 'cbi-value-field' }, [
					E('input', { 'class': 'cbi-input-text', style: 'width:200px', value: smbUser, placeholder: _('用户名'), id: 'fshare_smb_user' }),
					E('div', { 'class': 'cbi-value-description' }, _('字母、数字和 _ . - ，最长 24 位。改用户名后原账号会被移除。'))
				])
			]),
			E('div', { 'class': 'cbi-value' }, [
				E('label', { 'class': 'cbi-value-title' }, _('SMB 密码')),
				E('div', { 'class': 'cbi-value-field' }, [
					smbPassInput,
					E('button', { 'class': 'btn cbi-button cbi-button-apply', style: 'margin-top:8px', click: ui.createHandlerFn(this, function () {
						var uEl = document.getElementById('fshare_smb_user');
						var u = (uEl ? uEl.value : '').trim();
						var v = smbPassInput.value;
						return self.execCmd(['smb', 'user', u, v]).then(function (out) {
							smbMsg.textContent = out;
							if (out.indexOf('ok') === 0) { smbPassInput.value = ''; setTimeout(refresh, 1500); }
						});
					}) }, _('保存账号密码')),
					smbMsg,
					E('div', { 'class': 'cbi-value-description' }, _('两个框都填（密码至少 4 位），保存后服务会自动重启；改完记得用新账号重新连接。'))
				])
			])
		]);

		var davOk = dav[1] === '1';
		var davTls = dav[5] === '1';
		var davPort = dav[6] || '5255';
		var davHttps = 'https://192.168.100.1:' + davPort + '/dav/';
		var davHttp = 'http://192.168.100.1:5244/dav/';
		var davRows = E('table', { 'class': 'table' }, [
			E('tr', { 'class': 'tr table-titles' }, [E('th', { 'class': 'th' }, _('项目')), E('th', { 'class': 'th' }, _('值'))]),
			E('tr', { 'class': 'tr' }, [E('td', { 'class': 'td' }, _('状态')), E('td', { 'class': 'td' }, badge(davOk, _('可用'), _('不可用')))]),
			E('tr', { 'class': 'tr' }, [E('td', { 'class': 'td' }, _('HTTPS 地址（App 要求 https 时用这个）')), E('td', { 'class': 'td' }, [davHttps + '  ', badge(davTls, _('已开启'), _('未开启'))])]),
			E('tr', { 'class': 'tr' }, [E('td', { 'class': 'td' }, _('HTTP 地址（局域网内兼容老客户端）')), E('td', { 'class': 'td' }, davHttp)]),
			E('tr', { 'class': 'tr' }, [E('td', { 'class': 'td' }, _('证书')), E('td', { 'class': 'td' }, _('自签名证书（由路由器 uhttpd 证书转发，端口 5255）。首次连接时客户端会提示证书不受信任，选择「信任 / 继续 / 接受」即可；若 App 强制校验系统根证书，请看下方说明。'))]),
			E('tr', { 'class': 'tr' }, [E('td', { 'class': 'td' }, _('账号')), E('td', { 'class': 'td' }, dav[3] || '-')]),
			E('tr', { 'class': 'tr' }, [E('td', { 'class': 'td' }, _('密码')), E('td', { 'class': 'td' }, _('与小雅网盘的后台账号密码相同（可在「小雅网盘」页修改）'))]),
			E('tr', { 'class': 'tr' }, [E('td', { 'class': 'td' }, _('可访问的目录')), E('td', { 'class': 'td' }, _('/夸克网盘（直连网盘，容量不受路由器限制）、/本地（U 盘 58G）、/分享/*'))]),
			E('tr', { 'class': 'tr' }, [E('td', { 'class': 'td' }, _('为什么不用 SMB 直连网盘')), E('td', { 'class': 'td' }, _('SMB 只能共享真实文件系统；路由器内核没有 FUSE（kmod-fuse 与当前内核 ABI 不匹配装不上），无法把网盘挂成本地盘再转共享。所以「直连网盘」请走 WebDAV：数据由网盘 CDN 直连你的设备，不占路由器空间与带宽。'))])
		]);

		var davHowto = E('div', { 'class': 'cbi-section' }, [
			E('div', { 'class': 'cbi-value' }, [
				E('div', { 'class': 'cbi-value-field' }, [
					E('pre', { style: 'white-space:pre-wrap;font-size:12.5px;line-height:1.65;background:#f7f7f7;padding:12px;border-radius:6px;margin:0' }, [
						_('■ Windows（资源管理器映射网络驱动器）'),
						_('1) 推荐直接用 RaiDrive / NetDrive / Mountain Duck：选 WebDAV，地址 https://192.168.100.1:5255/dav，账号 root + 密码（勾选「信任自签名证书」）。'),
						_('2) 用 Windows 自带 WebClient 也行：注册表 HKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Services\\WebClient\\Parameters 新建 DWORD BasicAuthLevel = 2，重启 WebClient 服务；然后「映射网络驱动器」填 \\\\192.168.100.1@5255\\dav'),
						_('3) 系统会提示证书不受信任，选「是」。映射后里面就是「夸克网盘 / 本地 / 分享」。'),
						'',
						_('■ macOS（Finder 原生支持）'),
						_('访达 → 前往 → 连接服务器 → 输入 https://192.168.100.1:5255/dav → 注册用户 → root + 密码（证书提示点「继续」）。'),
						'',
						_('■ Android'),
						_('Solid Explorer / 文件夹同步 / MT管理器 / 各类支持 https 的 WebDAV App → 新增 WebDAV → 地址 https://192.168.100.1:5255/dav → 账号 root + 密码 → 证书校验选「信任所有 / 忽略」：'),
						_('　（大部分 App 有「接受自签名证书」开关；若没有，见下方「正式证书」办法）'),
						'',
						_('■ Linux'),
						_('sudo apt install davfs2   （或 dnf/pacman 对应包）'),
						_('sudo mount -t davfs https://192.168.100.1:5255/dav /mnt/quark -o username=root'),
						_('　（密码会提示输入；也可写进 /etc/davfs2/secrets 免交互）'),
						'',
						_('■ 电视盒子 / Infuse / VidHub / Kodi'),
						_('添加 WebDAV 源：https://192.168.100.1:5255/dav，用户 root + 密码，证书选项选信任。'),
						'',
						_('■ 直接看某个网盘目录'),
						_('只要在地址后面接目录名：https://192.168.100.1:5255/dav/夸克网盘　或　https://192.168.100.1:5255/dav/本地'),
						'',
						_('■ App 强制校验系统根证书、连自签名都不给过怎么办'),
						_('两条路：① 在路由器后台用 Lucky（已装）配个自己的域名 + Let us Encrypt 证书做反代；② 把 /etc/uhttpd.crt 这个自签证书装进设备的「受信任根证书」里，之后就不再报警。'),
						_('需要哪条告我，我帮你配。')
					].join(String.fromCharCode(10)))
				])
			])
		]);


	/* 定时控件：频率 + 日/星期 + 时间 */
	function cronText(spec) {
		var a = String(spec).trim().split(/\s+/);
		if (a[0] === 'daily') return _('每天') + ' ' + a[1];
		if (a[0] === 'weekly') return _('每周 星期') + a[1] + ' ' + a[2];
		if (a[0] === 'monthly') return _('每月') + a[1] + _('日') + ' ' + a[2];
		return spec;
	}
	function schedWidgets(self, prefix, cur, applyFn, baseArgs, offFn) {
		var a = String(cur || '').trim().split(/\s+/);
		var freqSel = E('select', { 'class': 'cbi-input-select', id: 'fshare_' + prefix + '_freq' }, [
			E('option', { value: 'daily' }, _('每天')),
			E('option', { value: 'weekly' }, _('每周')),
			E('option', { value: 'monthly' }, _('每月'))
		]);
		var defFreq = ['daily', 'weekly', 'monthly'].indexOf(a[0]) >= 0 ? a[0] : 'monthly';
		freqSel.value = defFreq;
		var dayIn = E('input', { 'class': 'cbi-input-text', style: 'width:70px', value: (defFreq === 'daily' ? '' : (defFreq === 'monthly' ? (a[1] || '1') : (a[1] || '1'))), placeholder: '1' });
		var timeIn = E('input', { 'class': 'cbi-input-text', style: 'width:100px', value: (defFreq === 'daily' ? (a[1] || '03:10') : (a[2] || '03:10')), placeholder: 'HH:MM' });
		var dayLbl = E('span', { style: 'margin:0 6px' }, defFreq === 'monthly' ? _('日') : _('星期(1-7)'));
		function sync() {
			var f = freqSel.value;
			dayIn.style.display = (f === 'daily') ? 'none' : '';
			dayLbl.style.display = (f === 'daily') ? 'none' : '';
			dayLbl.textContent = (f === 'monthly') ? _('日') : _('星期(1-7)');
		}
		freqSel.addEventListener('change', sync); sync();
		var wrap = E('div', {}, [
			freqSel, dayIn, dayLbl, timeIn,
			E('button', { 'class': 'btn cbi-button cbi-button-apply', style: 'margin-left:8px', click: ui.createHandlerFn(self, function () {
				var f = freqSel.value, t = timeIn.value.trim(), d = dayIn.value.trim();
				var args = baseArgs.concat([f]);
				if (f !== 'daily') args.push(d || (f === 'monthly' ? '1' : '1'));
				args.push(t);
				return applyFn(args);
			}) }, _('保存定时')),
			E('button', { 'class': 'btn cbi-button', style: 'margin-left:8px', click: ui.createHandlerFn(self, offFn) }, _('关闭定时'))
		]);
		return wrap;
	}

		var bkSrc = E('input', { 'class': 'cbi-input-text', value: bk.src || '/etc/libtv', style: 'width:100%' });
		var bkDst = E('input', { 'class': 'cbi-input-text', value: '/夸克网盘/备份', style: 'width:100%' });
		var cronSpec = String(cron || '').split('|')[0];
		var cronParts = cronSpec.split(/\s+/);
		var bkTime = E('input', { 'class': 'cbi-input-text', value: (cronParts[0] === 'daily' ? cronParts[1] : (cronParts[2] || '03:00')), style: 'width:100px', placeholder: 'HH:MM' });
		var bkOut = E('pre', { style: 'white-space:pre-wrap;font-size:12px;color:#666;max-height:200px;overflow:auto;margin:8px 0 0' },
			bk.finished ? ('上次备份：' + bk.finished + '\n源：' + bk.src + '\n目标：' + bk.dest +
				'\n文件：' + bk.total + '，成功 ' + bk.done + '，失败 ' + bk.failed) : '还没跑过备份');

		var bkRunBtn = E('button', { 'class': 'btn cbi-button cbi-button-apply' }, _('立即备份'));
		bkRunBtn.addEventListener('click', function () {
			bkRunBtn.disabled = true;
			bkOut.textContent = _('备份中…（文件多时需要几分钟，可以稍后回来刷新查看）');
			self.execCmd(['backup', 'run', bkSrc.value.trim(), bkDst.value.trim()]).then(function (out) {
				bkOut.textContent = out;
				bkRunBtn.disabled = false;
				ui.addNotification(null, E('p', {}, out));
			});
		});

		var bkSection = E('div', {}, [
			E('div', { 'class': 'cbi-value' }, [
				E('label', { 'class': 'cbi-value-title' }, _('要备份的本地目录')),
				E('div', { 'class': 'cbi-value-field' }, [bkSrc, E('div', { 'class': 'cbi-value-description' }, _('例：/etc（系统配置）、/srv/media（U 盘）、/srv/libtv（影视站）'))])
			]),
			E('div', { 'class': 'cbi-value' }, [
				E('label', { 'class': 'cbi-value-title' }, _('网盘目标目录')),
				E('div', { 'class': 'cbi-value-field' }, [bkDst, E('div', { 'class': 'cbi-value-description' }, _('必须是在 Alist 里能写入的目录，例如 /夸克网盘/备份'))])
			]),
			E('div', { 'class': 'cbi-value' }, [
				E('label', { 'class': 'cbi-value-title' }, _('定时备份')),
				E('div', { 'class': 'cbi-value-field' }, [
					schedWidgets(self, 'bk', cronSpec, function (args) {
						return self.execCmd(['backup', 'src', bkSrc.value.trim()])
							.then(function () { return self.execCmd(['backup', 'dst', bkDst.value.trim()]); })
							.then(function () { return self.execCmd(args); })
							.then(function (out) { ui.addNotification(null, E('p', {}, out)); location.reload(); });
					}, ['backup', 'cron'], function () {
						return self.execCmd(['backup', 'cron', 'off']).then(function (out) { ui.addNotification(null, E('p', {}, out)); location.reload(); });
					}),
					E('div', { 'class': 'cbi-value-description' }, cronSpec && cronSpec !== 'off' ? (_('当前定时：') + cronText(cronSpec)) : _('当前没有定时任务'))
				])
			]),
			E('div', { 'class': 'cbi-page-actions', style: 'margin:6px 0' }, [bkRunBtn]),
			bkOut
		]);

		var intro = E('p', { 'class': 'cbi-value-description' },
			_('SMB/CIFS 供 Windows、macOS、电视盒子、手机直接挂载读写；WebDAV 供群晖同步、手机文件管理器、Infuse/VidHub 等使用；网盘备份把本地目录整份上传到你已授权的网盘（走 Alist 写入，夸克、阿里云盘都支持）。'));

		/* ---------- 路由器月度快照 ---------- */
		var moOut = E('pre', { style: 'white-space:pre-wrap;font-size:12px;color:#666;max-height:180px;overflow:auto;margin:8px 0 0' },
			mo.finished ? ([
				'最近一次：' + mo.finished + '（' + mo.month + '）',
				'文件：' + mo.file,
				'大小：' + (mo.size / 1048576).toFixed(1) + ' MB',
				'网盘路径：' + mo.dest
			].join(String.fromCharCode(10))) : _('还没跑过快照'));

		var btnMonth = E('button', { 'class': 'btn cbi-button cbi-button-apply' }, _('立即快照'));
		var btnMonthPkg = E('button', { 'class': 'btn cbi-button' }, _('含安装包（慢/大）'));
		var btnLink = E('button', { 'class': 'btn cbi-button' }, _('获取下载链接'));

		function runMonth(withPkgs) {
			btnMonth.disabled = btnMonthPkg.disabled = true;
			moOut.textContent = _('快照生成中…（约 10–30 秒，含安装包会更久）');
			var args = withPkgs ? ['month', 'run', '--with-pkgs'] : ['month', 'run'];
			self.execCmd(args).then(function (out) {
				moOut.textContent = out;
				btnMonth.disabled = btnMonthPkg.disabled = false;
			});
		}
		btnMonth.addEventListener('click', function () { runMonth(false); });
		btnMonthPkg.addEventListener('click', function () { runMonth(true); });
		btnLink.addEventListener('click', function () {
			if (!mo.dest) { moOut.textContent = _('请先生成一次快照'); return; }
			var p = mo.dest + '/' + mo.file;
			self.execCmd(['month', 'link', p]).then(function (u) {
				moOut.textContent = u ? (_('下载链接（有效期约 10 分钟，任何设备可直接下载）：') + String.fromCharCode(10) + u.replace(/\u0026/g, '&'))
					: _('生成链接失败，可到 Alist 管理台里下载');
			});
		});

		var monthSection = E('div', {}, [
			E('p', { 'class': 'cbi-value-description' },
				_('每月自动把「路由器配置 + 自建服务的程序/图形化页面/汉化补丁 + 已装服务清单」打成一个 tar.gz 上传到夸克，保留最近 3 个月，更早的自动删除。含安装包时会把 apk 安装文件一起打进去（体积大、上传慢，一般在固件大版本前做一次即可）。')),
			E('div', { 'class': 'cbi-value' }, [
				E('label', { 'class': 'cbi-value-title' }, _('定时')),
				E('div', { 'class': 'cbi-value-field' }, [
					schedWidgets(self, 'mo', (moCron || 'monthly 1 03:10'), function (args) {
						return self.execCmd(args).then(function (out) { ui.addNotification(null, E('p', {}, out)); location.reload(); });
					}, ['month', 'cron'], function () {
						return self.execCmd(['month', 'cron', 'off']).then(function (out) { ui.addNotification(null, E('p', {}, out)); location.reload(); });
					}),
					E('div', { 'class': 'cbi-value-description' }, (moCron && moCron !== 'off') ? (_('当前定时：') + cronText(moCron)) : _('当前没有定时任务'))
				])
			]),
			E('div', { 'class': 'cbi-page-actions', style: 'margin:6px 0' }, [btnMonth, btnMonthPkg, btnLink]),
			moOut
		]);

		var dirsSection = E('div', {}, [
			E('p', { 'class': 'cbi-value-description' },
				_('先在网盘里建好分类目录，其他设备通过 SMB/WebDAV 上传时按下面这个结构放，网盘就不会乱：')),
			E('pre', { style: 'font-size:12px;color:#666;margin:6px 0 10px;white-space:pre-wrap' },
				['/夸克网盘/备份/', '  路由器月度快照/   路由器配置/', '  Android/  Windows/  macOS/  Linux/', '  照片/  文档/'].join(String.fromCharCode(10))),
			E('button', { 'class': 'btn cbi-button cbi-button-apply', click: ui.createHandlerFn(this, function () {
				return self.execCmd(['dirs']).then(function (o) { ui.addNotification(null, E('p', {}, o)); });
			}) }, _('一键建好分类目录'))
		]);

		var davHelp = E('div', { 'class': 'cbi-section' }, [
			E('div', { 'class': 'cbi-value' }, [
				E('div', { 'class': 'cbi-value-field' }, [
					E('pre', { style: 'white-space:pre-wrap;font-size:12.5px;line-height:1.65;background:#f7f7f7;padding:12px;border-radius:6px;margin:0' }, [
						_('共享地址：\\\\192.168.100.1\\media（等价写法 smb://192.168.100.1/media）'),
						_('账号 share　密码见上方「SMB 密码」　协议 SMB2/SMB3（SMB1 已禁用）'),
						'',
						_('■ Linux 图形界面'),
						_('文件管理器地址栏输入　smb://192.168.100.1/media'),
						'',
						_('■ Linux 命令行临时挂载'),
						_('sudo mount -t cifs //192.168.100.1/media /mnt/media -o username=share,password=你的密码,vers=3.0,iocharset=utf8,uid=$(id -u),gid=$(id -g)'),
						'',
						_('■ Linux 开机自动挂载（/etc/fstab）'),
						_('//192.168.100.1/media  /mnt/media  cifs  username=share,password=你的密码,vers=3.0,iocharset=utf8,uid=1000,gid=1000,nofail  0  0'),
						_('更安全：把账号密码写进 /etc/smb-cred（两行 username=share / password=你的密码，chmod 600），fstab 改成 credentials=/etc/smb-cred'),
						'',
						_('■ Android'),
						_('用支持 SMB2/SMB3 的文件管理器（系统「文件」、MT管理器、Solid Explorer、CX 文件管理器）：网络/局域网 → 添加 SMB 服务器 → 地址 192.168.100.1 → 共享 media → 登录类型「注册用户」→ 用户 share + 密码。'),
						_('个别老 App 只支持 SMB1 会连不上（已禁用 SMB1 以保证安全），换 App 即可；确实需要可告诉我临时放开。'),
						'',
						_('■ iPhone / iPad（系统「文件」）'),
						_('浏览 → 右上角「…」→ 连接服务器 → smb://192.168.100.1 → 注册用户 → share + 密码。'),
						'',
						_('■ 电视盒子 / 投影 / 播放器（Kodi、VLC、当贝、Infuse）'),
						_('添加网络位置：地址 192.168.100.1，共享 media，用户 share + 密码。')
					].join(String.fromCharCode(10)))
				])
			])
		]);

		return E('div', {}, [
			E('h2', {}, _('文件服务与网盘备份')),
			intro,
			E('h3', {}, _('SMB / CIFS 共享（本机硬盘 / U 盘）')),
			E('div', { 'class': 'cbi-value-description', style: 'margin:-4px 0 10px' },
				_('SMB 只能共享路由器本机的真实目录（默认 U 盘 /srv/media，58G）。要直接读写夸克网盘请用下面「WebDAV」——容量不受路由器限制，数据由网盘直连设备。')),
			smbRows, smbBtns, smbForms,
			E('h3', { style: 'margin-top:26px' }, _('怎么连接（各终端提示）')),
			davHelp,
			E('h3', { style: 'margin-top:26px' }, _('WebDAV')),
			davRows,
			davHowto,
			E('h3', { style: 'margin-top:26px' }, _('备份到网盘（单次/每天）')),
			bkSection,
			E('h3', { style: 'margin-top:26px' }, _('路由器月度快照（保留 3 个月）')),
			monthSection,
			E('h3', { style: 'margin-top:26px' }, _('其他设备的备份分类')),
			dirsSection,
			E('h3', { style: 'margin-top:26px' }, _('开销参考')),
			E('table', { 'class': 'table' }, [
				E('tr', { 'class': 'tr table-titles' }, [E('th', { 'class': 'th' }, _('项目')), E('th', { 'class': 'th' }, _('占用'))]),
				E('tr', { 'class': 'tr' }, [E('td', { 'class': 'td' }, _('SMB 服务内存')), E('td', { 'class': 'td' }, '约 12 MB（3 个 smbd 进程）')]),
				E('tr', { 'class': 'tr' }, [E('td', { 'class': 'td' }, _('WebDAV')), E('td', { 'class': 'td' }, _('0（复用小雅网盘的 Alist）'))]),
				E('tr', { 'class': 'tr' }, [E('td', { 'class': 'td' }, _('磁盘占用')), E('td', { 'class': 'td' }, _('系统分区已用 360 MB / 1.98 GB，快照文件只落在 /tmp 与网盘，不占系统分区'))]),
				E('tr', { 'class': 'tr' }, [E('td', { 'class': 'td' }, _('快照体积')), E('td', { 'class': 'td' }, _('约 18 MB/份（含安装包时 150–300 MB），3 份约 55 MB'))]),
				E('tr', { 'class': 'tr' }, [E('td', { 'class': 'td' }, _('快照耗时')), E('td', { 'class': 'td' }, _('打包约 7 秒 + 上传约 6 秒（18 MB 实测）'))])
			])
		]);
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
