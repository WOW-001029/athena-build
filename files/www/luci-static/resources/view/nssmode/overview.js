'use strict';
'require view';
'require fs';
'require ui';
'require uci';

/* NSS 硬件加速 <-> fwx 统计 互斥开关
 * 二选一：NSS/ECM offload 绕过 netfilter，fwx 统计看不到转发流量。 */

function call(mode) {
	return fs.exec('/usr/sbin/nssmode', [ mode ]).then(function (r) {
		var out = (r && r.stdout ? r.stdout : '').trim();
		ui.addNotification(null, E('p', {}, out || ('已切换到 ' + mode)), mode === 'nss' ? 'warning' : 'info');
		return refresh();
	});
}

function badge(text, kind) {
	return E('span', {
		'style': 'display:inline-block;padding:2px 10px;border-radius:10px;font-size:12px;font-weight:600;' +
			'background:' + (kind === 'ok' ? '#1f7a4d' : (kind === 'off' ? '#4a4a55' : '#8a6d1f')) + ';color:#fff'
	}, text);
}

function refresh() {
	return fs.exec('/usr/sbin/nssmode', [ 'status' ]).then(function (r) {
		var s = {};
		try { s = JSON.parse((r.stdout || '{}').trim()); } catch (e) {}

		var mode = s.mode || 'stats';
		var isNss = mode === 'nss';

		var box = document.getElementById('nssmode_body');
		if (!box) return;
		box.innerHTML = '';

		box.appendChild(E('div', { 'class': 'cbi-section' }, [
			E('h3', {}, '当前模式'),
			E('div', { 'style': 'margin:8px 0 14px' }, [
				isNss ? badge('NSS 硬件加速（统计关闭）', 'warn') : badge('fwx 统计（NSS 关闭）', 'ok')
			]),

			E('table', { 'class': 'table', 'style': 'width:auto' }, [
				E('tr', { 'class': 'tr' }, [
					E('td', { 'class': 'td', 'style': 'width:180px' }, 'NSS 驱动 qca-nss-drv'),
					E('td', { 'class': 'td' }, s.nss_drv === 'loaded' ? badge('已加载', 'ok') : badge('未加载', 'off'))
				]),
				E('tr', { 'class': 'tr' }, [
					E('td', { 'class': 'td' }, 'NSS ECM 加速引擎'),
					E('td', { 'class': 'td' }, s.nss_ecm === 'loaded' ? badge('已加载', 'ok') : badge('未加载', 'off'))
				]),
				E('tr', { 'class': 'tr' }, [
					E('td', { 'class': 'td' }, 'NSS 数据面 qca-nss-dp'),
					E('td', { 'class': 'td' }, s.nss_dp === 'loaded' ? badge('已加载', 'ok') : badge('未加载', 'off'))
				]),
				E('tr', { 'class': 'tr' }, [
					E('td', { 'class': 'td' }, 'fwx 统计服务'),
					E('td', { 'class': 'td' }, (s.fwx_svc === 'running' ? badge('运行中', 'ok') :
						(s.fwx_svc === 'absent' ? badge('未安装', 'off') : badge('已停止', 'off'))))
				])
			]),

			E('div', { 'style': 'margin-top:16px;display:flex;gap:10px;flex-wrap:wrap' }, [
				E('button', {
					'class': 'btn cbi-button cbi-button-apply',
					'disabled': isNss ? true : null,
					'click': ui.createHandlerFn(this, function () {
						return call('nss');
					})
				}, '启用 NSS（关闭统计）'),
				E('button', {
					'class': 'btn cbi-button cbi-button-save',
					'disabled': isNss ? null : true,
					'click': ui.createHandlerFn(this, function () {
						return call('stats');
					})
				}, '启用统计（关闭 NSS）'),
				E('button', {
					'class': 'btn cbi-button',
					'click': ui.createHandlerFn(this, function () { return refresh(); })
				}, '刷新')
			]),

			E('div', { 'class': 'cbi-value-description', 'style': 'margin-top:14px;line-height:1.7' }, [
				E('p', {}, '说明：NSS/ECM 走高通硬件快速路径，会绕过 Linux netfilter，' +
					'所以 fwx 的「活跃网址 / 应用统计 / 流量归属」在 NSS 开启时统计不到转发流量 —— 二者只能二选一。'),
				E('p', {}, '· NSS 模式：转发几乎不占 CPU，适合千兆跑满、下载、多设备。'),
				E('p', {}, '· 统计模式：fwx 全功能可用（活跃网址、应用识别、限速、行为管理），转发由 CPU 处理。'),
				E('p', {}, '切换会重启对应的内核模块，正在传输的连接会短暂中断（约 1~3 秒）。')
			])
		]));
	});
}

return view.extend({
	load: function () { return Promise.resolve(); },

	render: function () {
		var v = E('div', { 'class': 'cbi-map' }, [
			E('h2', {}, 'NSS / 统计 切换'),
			E('div', { 'class': 'cbi-map-descr' }, '硬件加速（NSS）与流量统计（fwx）二选一，随时切换，无需重启路由器。'),
			E('div', { 'id': 'nssmode_body' }, E('em', {}, '读取中…'))
		]);
		refresh();
		return v;
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
