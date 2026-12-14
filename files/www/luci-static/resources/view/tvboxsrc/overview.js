'require view';
'require fs';
'require ui';

return view.extend({
	load: function() {
		return fs.exec('/usr/sbin/tvboxctl', ['list']).then(function(res) {
			try { return JSON.parse(res.stdout || '[]'); } catch (e) { return []; }
		}).catch(function() { return []; });
	},

	render: function(list) {
		var self = this;
		var rows = (list || []).map(function(it) {
			var cls = (it.status || '').indexOf('正常') === 0 ? 'label success'
				: ((it.status || '').indexOf('失败') === 0 ? 'label danger' : 'label');
			return E('tr', { 'class': 'tr' }, [
				E('td', { 'class': 'td' }, [ E('strong', {}, [ it.name ]), E('br'),
					E('small', {}, [ it.url ]) ]),
				E('td', { 'class': 'td' }, [ E('span', { 'class': cls }, [ it.status || '未更新' ]) ]),
				E('td', { 'class': 'td' }, [ it.sites || '0' ]),
				E('td', { 'class': 'td' }, [ E('small', {}, [ (it.size || '0') + ' B' + (it.md5 ? ' · ' + it.md5.substring(0, 8) : '') ]) ]),
				E('td', { 'class': 'td' }, [ E('small', {}, [ it.updated || '-' ]) ]),
				E('td', { 'class': 'td' }, [
					E('button', { 'class': 'btn cbi-button cbi-button-action', 'click': function() {
						return self.handleUpdate(it.name);
					} }, [ '更新' ]), ' ',
					E('button', { 'class': 'btn cbi-button cbi-button-remove', 'click': function() {
						return self.handleDelete(it.name);
					} }, [ '删除' ]), ' ',
					E('a', { 'class': 'btn cbi-button', 'href': '/tvbox/' + it.file, 'target': '_blank' }, [ '查看' ])
				])
			]);
		});

		return E([], [
			E('h2', {}, [ 'TVBox 订阅管理' ]),
			E('div', { 'class': 'cbi-map-descr' }, [
				'管理 TVBox / 影视壳的订阅地址（如 fty.json）。系统会抓取订阅、下载并校验 spider(jar)、把地址改写成本机地址，',
				'落地到 ', E('code', {}, [ '/www/tvbox/' ]), '，然后可以用 ',
				E('code', {}, [ 'http://192.168.100.1/tvbox/<文件名>' ]), ' 直接喂给 TVBox 客户端。'
			]),

			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, [ '已配置订阅' ]),
				(list && list.length) ? E('table', { 'class': 'table cbi-section-table' }, [
					E('tr', { 'class': 'tr table-titles' }, [
						E('th', { 'class': 'th' }, [ '名称 / 地址' ]),
						E('th', { 'class': 'th' }, [ '状态' ]),
						E('th', { 'class': 'th' }, [ '站点数' ]),
						E('th', { 'class': 'th' }, [ '大小 / md5' ]),
						E('th', { 'class': 'th' }, [ '更新时间' ]),
						E('th', { 'class': 'th' }, [ '操作' ])
					])
				].concat(rows)) : E('p', {}, [ '还没有配置任何订阅。' ]),
				E('div', { 'style': 'margin-top:1em' }, [
					E('button', { 'class': 'btn cbi-button cbi-button-apply', 'click': function() {
						return self.handleUpdate('');
					} }, [ '全部更新' ])
				])
			]),

			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, [ '添加订阅' ]),
				E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, [ '名称' ]),
					E('div', { 'class': 'cbi-value-field' }, [
						E('input', { 'id': 'tvb_name', 'class': 'cbi-input-text', 'placeholder': '例如 fty' })
					])
				]),
				E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, [ '订阅地址' ]),
					E('div', { 'class': 'cbi-value-field' }, [
						E('input', { 'id': 'tvb_url', 'class': 'cbi-input-text', 'style': 'width:38em', 'placeholder': 'https://example.com/fty.json' })
					])
				]),
				E('div', { 'class': 'cbi-page-actions' }, [
					E('button', { 'class': 'btn cbi-button cbi-button-add', 'click': function() {
						return self.handleAdd();
					} }, [ '添加并更新' ])
				])
			]),

			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, [ '说明' ]),
				E('p', {}, [ '· 抓取使用 curl-impersonate（Chrome 指纹），可过部分站点的 TLS(JA3) 过滤。' ]),
				E('p', {}, [ '· spider 若声明 md5，下载后会校验；不符则判定失败、不覆盖旧文件。' ]),
				E('p', {}, [ '· 定时更新：crontab 里 ' + '20 7 * * *' + ' 调用 /usr/sbin/tvboxctl update。' ])
			])
		]);
	},

	handleUpdate: function(name) {
		ui.showModal(null, [ E('p', { 'class': 'spinning' }, [ name ? ('正在更新 ' + name + ' …') : '正在更新全部订阅 …' ]) ]);
		return fs.exec('/usr/sbin/tvboxctl', ['update'].concat(name ? [name] : [])).then(function(res) {
			ui.hideModal();
			ui.addNotification(null, E('p', {}, [ (res.stdout || '').split('\n').filter(function(l) { return l.indexOf('OK') === 0 || l.indexOf('ERR') === 0; }).join('；') || '完成' ]));
			return this.load().then(function(l) { location.reload(); });
		}.bind(this)).catch(function(e) {
			ui.hideModal();
			ui.addNotification(null, E('p', {}, [ '更新失败：' + e ]), 'danger');
		});
	},

	handleAdd: function() {
		var name = (document.getElementById('tvb_name').value || '').trim();
		var url = (document.getElementById('tvb_url').value || '').trim();
		if (!name || !url) { ui.addNotification(null, E('p', {}, [ '名称和地址都要填' ]), 'warning'); return; }
		return fs.exec('/usr/sbin/tvboxctl', ['add', name, url]).then(function(res) {
			if ((res.stdout || '').indexOf('ok') !== 0) { ui.addNotification(null, E('p', {}, [ res.stdout || '添加失败' ]), 'danger'); return; }
			return fs.exec('/usr/sbin/tvboxctl', ['update', name]).then(function() { location.reload(); });
		});
	},

	handleDelete: function(name) {
		if (!confirm('确定删除订阅 ' + name + ' ？（同时删除已落地的文件）')) return;
		return fs.exec('/usr/sbin/tvboxctl', ['del', name]).then(function() { location.reload(); });
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
