'use strict';
'require view';
'require fs';
'require ui';
'require uci';

function badge(t, ok) {
	return E('span', { 'style': 'display:inline-block;padding:2px 10px;border-radius:10px;font-size:12px;font-weight:600;background:' + (ok ? '#1f7a4d' : '#6b6b75') + ';color:#fff' }, t);
}

function refresh() {
	return fs.exec('/usr/sbin/netaccel', [ 'status' ]).then(function (r) {
		var s = {};
		try { s = JSON.parse((r.stdout || '{}').trim()); } catch (e) {}
		var on = s.flow_offload === '1';
		var box = document.getElementById('na_body');
		if (!box) return;
		box.innerHTML = '';
		box.appendChild(E('div', { 'class': 'cbi-section' }, [
			E('h3', {}, '当前状态'),
			E('table', { 'class': 'table', 'style': 'width:auto' }, [
				E('tr', { 'class': 'tr' }, [ E('td', { 'class': 'td', 'style': 'width:200px' }, '软件流量分载'), E('td', { 'class': 'td' }, on ? badge('已开启', 1) : badge('已关闭', 0)) ]),
				E('tr', { 'class': 'tr' }, [ E('td', { 'class': 'td' }, '硬件分载（NSS）'), E('td', { 'class': 'td' }, badge('本版未编入', 0)) ]),
				E('tr', { 'class': 'tr' }, [ E('td', { 'class': 'td' }, 'BBR 拥塞控制'), E('td', { 'class': 'td' }, s.bbr === 'yes' ? badge('可用', 1) : badge('内核未编入', 0)) ]),
				E('tr', { 'class': 'tr' }, [ E('td', { 'class': 'td' }, 'DNS 缓存'), E('td', { 'class': 'td' }, badge('dnsmasq 默认 1000 条', 1)) ])
			]),
			E('div', { 'style': 'margin-top:16px;display:flex;gap:10px;flex-wrap:wrap' }, [
				E('button', { 'class': 'btn cbi-button cbi-button-apply', 'disabled': on ? true : null,
					'click': ui.createHandlerFn(this, function () { return fs.exec('/usr/sbin/netaccel', ['on']).then(refresh); }) }, '开启加速（关闭统计）'),
				E('button', { 'class': 'btn cbi-button cbi-button-save', 'disabled': on ? null : true,
					'click': ui.createHandlerFn(this, function () { return fs.exec('/usr/sbin/netaccel', ['off']).then(refresh); }) }, '开启统计（关闭加速）'),
				E('button', { 'class': 'btn cbi-button', 'click': ui.createHandlerFn(this, function () { return refresh(); }) }, '刷新')
			]),
			E('div', { 'class': 'cbi-value-description', 'style': 'margin-top:14px;line-height:1.7' }, [
				E('p', {}, '加速模式：首包走完整防火墙规则，后续整条连接交给内核 flowtable，500M 宽带可跑满，CPU 占用接近 0。'),
				E('p', {}, '统计模式：每个包都过 fwx 钩子，可用「活跃网址/应用识别/流量归属」，转发约 300–450Mbps。'),
				E('p', {}, '切换只改防火墙配置并重启 fw4（约 1 秒），不卸载任何内核模块，不会断网。')
			])
		]));
	});
}

return view.extend({
	load: function () { return Promise.resolve(); },
	render: function () {
		var v = E('div', { 'class': 'cbi-map' }, [
			E('h2', {}, '网络加速'),
			E('div', { 'class': 'cbi-map-descr' }, '500M 宽带的转发加速；与 fwx 应用统计二选一。'),
			E('div', { 'id': 'na_body' }, E('em', {}, '读取中…'))
		]);
		refresh();
		return v;
	},
	handleSaveApply: null, handleSave: null, handleReset: null
});
