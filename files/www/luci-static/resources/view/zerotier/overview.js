'use strict';
'require view';
'require fs';
'require ui';

var CTL = '/usr/bin/ztctl';

function run(args) {
	return fs.exec(CTL, args).then(function (res) {
		return { code: res.code, out: (res.stdout || '').trim(), err: (res.stderr || '').trim() };
	}, function (err) {
		return { code: -1, out: '', err: String(err) };
	});
}

function parseStatus(out) {
	var st = { running: '0', version: '-', nodeid: '-', online: '-' }, nets = [];
	(out || '').split('\n').forEach(function (line) {
		var p = line.split('|');
		if (p[0] === 'STATE') {
			st.running = p[1] || '0';
			st.version = p[2] || '-';
			st.nodeid = p[3] || '-';
			st.online = p[4] || '-';
		} else if (p[0] === 'NET' && p[1]) {
			nets.push({ id: p[1], name: p[2], status: p[3], type: p[4], dev: p[5], ips: p[6], managed: p[7] });
		}
	});
	return { st: st, nets: nets };
}

function badge(text, ok) {
	return E('span', {
		'style': 'display:inline-block;padding:2px 8px;border-radius:10px;font-size:12px;color:#fff;background:' + (ok ? '#2e7d32' : '#c62828')
	}, [text]);
}

return view.extend({
	load: function () {
		return run(['status']);
	},

	render: function (res) {
		var parsed = parseStatus(res.out);
		var st = parsed.st, nets = parsed.nets;
		var self = this;

		function refresh() {
			return run(['status']).then(function (r) {
				ui.hideModal();
				var p = parseStatus(r.out);
				location.reload();
				return p;
			});
		}

		function doRun(args, okMsg) {
			return run(args).then(function (r) {
				var msg = (r.out || r.err || '').trim();
				ui.addNotification(null, E('p', {}, [msg || (okMsg || '')]), r.code === 0 ? 'info' : 'danger');
				if (r.code === 0) setTimeout(function () { location.reload(); }, 800);
			});
		}

		/* ---------- 运行状态 ---------- */
		var statusTable = E('table', { 'class': 'table' }, [
			E('tr', { 'class': 'tr table-titles' }, [
				E('th', { 'class': 'th' }, _('项目')),
				E('th', { 'class': 'th' }, _('值'))
			]),
			E('tr', { 'class': 'tr' }, [
				E('td', { 'class': 'td' }, _('服务状态')),
				E('td', { 'class': 'td' }, [badge(st.running === '1' ? _('运行中') : _('已停止'), st.running === '1')])
			]),
			E('tr', { 'class': 'tr' }, [
				E('td', { 'class': 'td' }, _('在线状态')),
				E('td', { 'class': 'td' }, [badge(st.online === 'ONLINE' ? 'ONLINE' : st.online, st.online === 'ONLINE')])
			]),
			E('tr', { 'class': 'tr' }, [
				E('td', { 'class': 'td' }, _('节点 ID（Node ID）')),
				E('td', { 'class': 'td' }, [E('code', {}, [st.nodeid])])
			]),
			E('tr', { 'class': 'tr' }, [
				E('td', { 'class': 'td' }, _('版本')),
				E('td', { 'class': 'td' }, [st.version])
			]),
			E('tr', { 'class': 'tr' }, [
				E('td', { 'class': 'td' }, _('已加入网络数')),
				E('td', { 'class': 'td' }, [String(nets.length)])
			])
		]);

		var btnRestart = E('button', {
			'class': 'btn cbi-button cbi-button-reload',
			'click': ui.createHandlerFn(this, function () { return doRun(['restart'], _('已重启')); })
		}, _('重启服务'));

		var btnToggle = E('button', {
			'class': 'btn cbi-button cbi-button-apply',
			'click': ui.createHandlerFn(this, function () {
				return doRun([st.running === '1' ? 'disable' : 'enable'], _('已切换'));
			})
		}, st.running === '1' ? _('停止服务') : _('启动服务'));

		var btnReload = E('button', {
			'class': 'btn cbi-button',
			'click': function () { location.reload(); }
		}, _('刷新'));

		/* ---------- 网络列表 ---------- */
		var rows = [
			E('tr', { 'class': 'tr table-titles' }, [
				E('th', { 'class': 'th' }, _('网络 ID')),
				E('th', { 'class': 'th' }, _('名称备注')),
				E('th', { 'class': 'th' }, _('状态')),
				E('th', { 'class': 'th' }, _('分配到的 IP')),
				E('th', { 'class': 'th' }, _('虚拟网卡')),
				E('th', { 'class': 'th' }, _('操作'))
			])
		];

		if (nets.length === 0) {
			rows.push(E('tr', { 'class': 'tr' }, [
				E('td', { 'class': 'td', 'colspan': 6 }, [E('em', {}, [_('还没有加入任何网络')])])
			]));
		}

		nets.forEach(function (n) {
			rows.push(E('tr', { 'class': 'tr' }, [
				E('td', { 'class': 'td' }, [E('code', {}, [n.id])]),
				E('td', { 'class': 'td' }, [n.name]),
				E('td', { 'class': 'td' }, [badge(n.status, n.status === 'OK')]),
				E('td', { 'class': 'td' }, [n.ips]),
				E('td', { 'class': 'td' }, [n.dev]),
				E('td', { 'class': 'td' }, [
					E('button', {
						'class': 'btn cbi-button cbi-button-remove',
						'click': ui.createHandlerFn(self, function () {
							if (!confirm(_('确定退出网络 %s 吗？').format(n.id)))
								return;
							return doRun(['leave', n.id], _('已退出'));
						})
					}, _('退出'))
				])
			]));
		});

		/* ---------- 加入网络 ---------- */
		var inputId = E('input', {
			'class': 'cbi-input-text',
			'style': 'width:320px',
			'placeholder': '8056c2e21c000001'
		});
		var btnJoin = E('button', {
			'class': 'btn cbi-button cbi-button-add',
			'click': ui.createHandlerFn(this, function () {
				var id = (inputId.value || '').trim().toLowerCase();
				if (!/^[0-9a-f]{16}$/.test(id)) {
					ui.addNotification(null, E('p', {}, [_('网络 ID 必须是 16 位十六进制字符')]), 'danger');
					return;
				}
				return doRun(['join', id], _('已提交加入请求'));
			})
		}, _('加入网络'));

		return E('div', {}, [
			E('h2', {}, [_('零叠（ZeroTier）虚拟局域网')]),
			E('p', { 'class': 'cbi-section-descr' }, [
				_('零叠是一个虚拟局域网工具，把一个网络 ID 加入后，设备就像连在同一个交换机上，可远程访问路由器和内网设备。')
			]),

			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, [_('运行状态')]),
				statusTable,
				E('div', { 'style': 'margin-top:10px' }, [btnRestart, ' ', btnToggle, ' ', btnReload])
			]),

			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, [_('已加入的网络')]),
				E('table', { 'class': 'table' }, rows)
			]),

			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, [_('加入网络')]),
				E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, _('网络 ID')),
					E('div', { 'class': 'cbi-value-field' }, [inputId])
				]),
				E('div', { 'class': 'cbi-value' }, [
					E('div', { 'class': 'cbi-value-field' }, [btnJoin])
				]),
				E('p', { 'class': 'cbi-section-descr' }, [
					_('加入后需要到 my.zerotier.com 登录，在对应网络的成员列表里勾选 Auth（授权），本机才会被分配 IP。')
				])
			]),

			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, [_('说明')]),
				E('p', {}, [
					_('配置文件：/etc/config/zerotier；服务：/etc/init.d/zerotier；命令行：zerotier-cli info / listnetworks / peers。')
				]),
				E('p', {}, [
					_('防火墙：已为本机的 zt* 接口单独建了 firewall 区域（名 zerotier），与 lan 双向放行；若加入新网络后无法访问，请确认该网络的 IP 段没有与内网冲突。')
				])
			])
		]);
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
