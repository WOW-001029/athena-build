'use strict';
'require view';
'require fs';
'require ui';
'require uci';

var CTL = '/usr/bin/libretvctl';

function exec(args) {
	return fs.exec(CTL, args).then(function(res) {
		if (res.code !== 0)
			throw new Error(((res.stderr || '') + (res.stdout || '')).trim() || ('exit ' + res.code));
		return (res.stdout || '').trim();
	});
}

function jparse(s) {
	try { return JSON.parse(s); } catch (e) { return null; }
}

function fmtSize(s) {
	return s || '-';
}

return view.extend({
	load: function() {
		return Promise.all([
			exec([ 'status' ]).then(jparse),
			exec([ 'list' ]).then(jparse),
			exec([ 'auth', 'status' ]).then(jparse),
			exec([ 'auth', 'list' ]).then(jparse),
			exec([ 'src', 'list' ]).then(jparse).catch(function() { return []; })
		]);
	},

	render: function(data) {
		var st = (data && data[0]) || {};
		var list = (data && data[1]) || [];
		var auth = (data && data[2]) || {};
		var users = (data && data[3]) || [];
		var customs = (data && data[4]) || [];
		var siteUrl = 'http://' + window.location.hostname + '/cgi-bin/tv/';

		function reloadSoon(ms) {
			window.setTimeout(function() { location.reload(); }, ms || 600);
		}

		function notify(msg, kind) {
			ui.addNotification(null, E('p', {}, msg), kind || 'info');
		}

		var rows = [
			[ _('运行状态'), st.enabled ? E('span', { 'style': 'color:#2e7d32;font-weight:bold' }, _('已启用')) : E('span', { 'style': 'color:#c62828;font-weight:bold' }, _('已停用')) ],
			[ _('访问地址'), E('a', { 'href': siteUrl, 'target': '_blank' }, siteUrl) ],
			[ _('登录保护'), auth.enabled
				? E('span', {}, [ E('span', { 'style': 'color:#2e7d32;font-weight:bold' }, _('已开启')), '（' + _('账号数') + '：' + users.length + '）' ])
				: E('span', { 'style': 'color:#c62828;font-weight:bold' }, _('已关闭')) ],
			[ _('安装目录'), '/srv/libtv/www' ],
			[ _('默认数据源'), (st.sourceName || '-') + '（' + (st.source || '-') + '）' ],
			[ _('文件数量'), String(st.files || 0) + ' ' + _('个') ],
			[ _('占用空间'), fmtSize(st.size) ],
			[ _('更新时间'), st.updated || '-' ]
		];

		var statusTable = E('table', { 'class': 'table' }, rows.map(function(r) {
			return E('tr', { 'class': 'tr' }, [
				E('td', { 'class': 'td', 'width': '30%' }, r[0]),
				E('td', { 'class': 'td' }, r[1])
			]);
		}));

		var toggleBtn = E('button', {
			'class': 'btn cbi-button cbi-button-' + (st.enabled ? 'reset' : 'apply'),
			'click': ui.createHandlerFn(this, function() {
				return exec([ st.enabled ? 'disable' : 'enable' ]).then(function() {
					reloadSoon(300);
				});
			})
		}, st.enabled ? _('停用站点') : _('启用站点'));

		var toggleAuthBtn = E('button', {
			'class': 'btn cbi-button cbi-button-' + (auth.enabled ? 'reset' : 'apply'),
			'click': ui.createHandlerFn(this, function() {
				return exec([ 'auth', auth.enabled ? 'disable' : 'enable' ]).then(function() {
					notify(auth.enabled ? _('登录保护已关闭') : _('登录保护已开启'));
					reloadSoon();
				});
			})
		}, auth.enabled ? _('关闭登录保护') : _('开启登录保护'));

		/* ---------- 账号管理 ---------- */
		var userRows = users.map(function(u) {
			var resetBtn = E('button', {
				'class': 'btn cbi-button cbi-button-action',
				'click': ui.createHandlerFn(this, function() {
					var p = window.prompt(_('为账号「%s」设置新密码（至少 4 位）').format(u.user), '');
					if (p === null) return;
					if ((p || '').length < 4) { notify(_('密码至少 4 位'), 'warning'); return; }
					return exec([ 'auth', 'pass', u.user, p ]).then(function() {
						notify(_('账号 %s 的密码已更新，该账号旧会话已失效').format(u.user));
						reloadSoon();
					}).catch(function(e) { notify(_('操作失败') + '：' + e.message, 'danger'); });
				})
			}, _('重置密码'));

			var delBtn = E('button', {
				'class': 'btn cbi-button cbi-button-reset',
				'click': ui.createHandlerFn(this, function() {
					if (!window.confirm(_('确定删除账号「%s」？该账号的观看记录会一并删除。').format(u.user)))
						return;
					return exec([ 'auth', 'del', u.user ]).then(function() {
						notify(_('账号 %s 已删除').format(u.user));
						reloadSoon();
					}).catch(function(e) { notify(_('删除失败') + '：' + e.message, 'danger'); });
				})
			}, _('删除'));

			return E('tr', { 'class': 'tr' }, [
				E('td', { 'class': 'td' }, u.user),
				E('td', { 'class': 'td' }, String(u.records || 0) + ' ' + _('条')),
				E('td', { 'class': 'td' }, [ resetBtn, ' ', delBtn ])
			]);
		});

		var userTable = E('table', { 'class': 'table' }, [
			E('tr', { 'class': 'tr table-titles' }, [
				E('th', { 'class': 'th' }, _('账号')),
				E('th', { 'class': 'th' }, _('观看记录')),
				E('th', { 'class': 'th' }, _('操作'))
			])
		].concat(userRows.length ? userRows : [ E('tr', { 'class': 'tr' }, [
			E('td', { 'class': 'td', 'colspan': '3' }, _('暂无账号'))
		]) ]));

		var newUser = E('input', { 'class': 'cbi-input-text', 'style': 'width:14em', 'placeholder': _('用户名，字母数字') });
		var newPass = E('input', { 'class': 'cbi-input-text', 'type': 'password', 'style': 'width:14em', 'placeholder': _('密码，至少 4 位') });

		var addBtn = E('button', {
			'class': 'btn cbi-button cbi-button-add',
			'click': ui.createHandlerFn(this, function() {
				var u = (newUser.value || '').trim();
				var p = newPass.value || '';
				if (!/^[A-Za-z0-9_.-]{1,24}$/.test(u)) { notify(_('用户名为 1-24 位字母、数字、下划线、点或横线'), 'warning'); return; }
				if (p.length < 4) { notify(_('密码至少 4 位'), 'warning'); return; }
				return exec([ 'auth', 'add', u, p ]).then(function() {
					notify(_('账号 %s 已创建').format(u));
					reloadSoon();
				}).catch(function(e) { notify(_('创建失败') + '：' + e.message, 'danger'); });
			})
		}, _('新增账号'));

		/* ---------- 数据源 ---------- */
		var options = list.map(function(s) {
			var opt = E('option', { 'value': s.id }, s.name + '（' + s.api + '）');
			if (s.id === st.source)
				opt.selected = true;
			return opt;
		});

		var select = E('select', { 'class': 'cbi-input-select' }, options.length ? options : E('option', {}, '-'));

		var saveBtn = E('button', {
			'class': 'btn cbi-button cbi-button-save',
			'click': ui.createHandlerFn(this, function() {
				return exec([ 'set', select.value ]).then(function() {
					notify(_('默认数据源已更新'));
					reloadSoon(500);
				});
			})
		}, _('保存'));

		var resultBox = E('div', { 'style': 'margin-top:1em' }, E('em', {}, _('尚未测试')));
		var testBtn = E('button', {
			'class': 'btn cbi-button cbi-button-action',
			'click': ui.createHandlerFn(this, function() {
				resultBox.innerHTML = '';
				resultBox.appendChild(E('em', {}, _('正在测试，请稍候…')));
				return exec([ 'test' ]).then(function(out) {
					var arr = jparse(out) || [];
					resultBox.innerHTML = '';
					resultBox.appendChild(E('table', { 'class': 'table' }, arr.map(function(r) {
						return E('tr', { 'class': 'tr' }, [
							E('td', { 'class': 'td', 'width': '30%' }, r.name + '（' + r.id + '）'),
							E('td', { 'class': 'td', 'width': '20%' }, r.ok
								? E('span', { 'style': 'color:#2e7d32;font-weight:bold' }, _('可用'))
								: E('span', { 'style': 'color:#c62828;font-weight:bold' }, _('不可用'))),
							E('td', { 'class': 'td' }, String(r.msg || ''))
						]);
					})));
				});
			})
		}, _('测试全部数据源'));

		/* ---------- 订阅源导入 ---------- */
		function parseSubscription(txt) {
			var out = [], seen = {};
			function push(name, api) {
				api = String(api == null ? '' : api).trim().replace(/["'<>,)]+/g, '').replace(/\/+$/, '');
				if (!/^https?:\/\//i.test(api)) return;
				if (!/api\.php|provide\/vod|\/vod\//i.test(api)) return;
				var key = api.toLowerCase();
				if (seen[key]) return;
				seen[key] = 1;
				out.push({ name: String(name || api).replace(/["'<>\t\r\n]/g, '').slice(0, 24) || api, api: api });
			}
			var j = null;
			try { j = JSON.parse(txt); } catch (e) { j = null; }
			if (j) {
				var arr = j.sites || j.urls || j.site || (Array.isArray(j) ? j : []);
				if (Array.isArray(arr)) {
					arr.forEach(function(s) {
						if (!s) return;
						var api = s.api || s.url || s.ext || s.api_url || '';
						if (typeof api !== 'string') return;
						var m = api.match(/https?:\/\/[^\s"'<>]+/);
						push(s.name || s.key || s.title, m ? m[0] : api);
					});
				}
			}
			var re = /https?:\/\/[^\s"'<>,)\]}+]+/g, m2;
			while ((m2 = re.exec(txt))) {
				if (/api\.php/i.test(m2[0])) push('', m2[0]);
			}
			return out;
		}

		var subUrl = E('input', {
			'class': 'cbi-input-text',
			'style': 'width:100%',
			'placeholder': _('订阅地址（路由器能访问的），例如 https://xxx/fty.json')
		});
		var importUrlBtn = E('button', {
			'class': 'btn cbi-button cbi-button-action',
			'click': function() {
				var u = String(subUrl.value || '').trim();
				if (!/^https?:\/\//i.test(u)) { notify(_('请填写 http(s) 开头的订阅地址')); return; }
				notify(_('正在抓取订阅…'));
				exec([ 'src', 'import', u ]).then(function(out) {
					var j = jparse(out) || {};
					var added = j.added || 0, fetched = j.fetched || 0, spider = j.spider || 0;
					if (!fetched && spider)
						notify(_('这个订阅里有 ') + spider + _(' 个 TVBox spider 站点，但没有 CMS 采集接口（api.php），本站用不了'), 'warning');
					else if (!fetched)
						notify(_('订阅里没找到 CMS 采集接口（需要 …/api.php/provide/vod/ 这类地址）'), 'warning');
					else
						notify(_('订阅导入完成：抓到 ') + fetched + _(' 个采集接口，新增 ') + added + _(' 个'));
					reloadSoon(1200);
				}).catch(function(e) {
					notify(_('抓取失败：路由器打不开这个地址（可改用下面的粘贴方式）'), 'danger');
				});
			}
		}, _('从地址导入'));

		var subInput = E('textarea', {
			'style': 'width:100%;height:7em;font-family:monospace;font-size:12px',
			'placeholder': _('粘贴 TVBox 订阅 JSON 的内容，或一行一个采集接口（…/api.php/provide/vod/）')
		});
		var importBox = E('div', { 'style': 'margin-top:.6em' });
		var importBtn = E('button', {
			'class': 'btn cbi-button cbi-button-action',
			'click': function() {
				var txt = String(subInput.value || '').trim();
				importBox.innerHTML = '';
				if (!txt) { notify(_('请先粘贴订阅内容')); return; }
				var found = parseSubscription(txt);
				if (!found.length) {
					importBox.appendChild(E('p', { 'style': 'color:#c62828' },
						_('没有解析到采集接口（需要形如 https://xxx/api.php/provide/vod/ 的地址）')));
					return;
				}
				var ul = E('ul', { 'style': 'margin:.3em 0' }, found.map(function(s) {
					return E('li', {}, s.name + ' — ' + s.api);
				}));
				var goBtn = E('button', {
					'class': 'btn cbi-button cbi-button-apply',
					'click': function() {
						var seq = Promise.resolve(), added = 0, dup = 0, fail = 0;
						found.forEach(function(s) {
							seq = seq.then(function() {
								return exec([ 'src', 'add', s.name, s.api ]).then(function(out) {
									if (out.indexOf('dup') === 0) dup++; else added++;
								}).catch(function() { fail++; });
							});
						});
						seq.then(function() {
							notify(_('导入完成：新增 ') + added + _(' 个，已存在 ') + dup + _(' 个') + (fail ? (_('，失败 ') + fail + _(' 个')) : ''));
							reloadSoon(900);
						});
					}
				}, _('确认导入（') + found.length + _(' 个）'));
				importBox.appendChild(E('p', {}, _('解析到 ') + found.length + _(' 个采集接口：')));
				importBox.appendChild(ul);
				importBox.appendChild(goBtn);
			}
		}, _('解析'));

		var customRows = customs.map(function(s) {
			var delBtn2 = E('button', {
				'class': 'btn cbi-button cbi-button-remove',
				'click': function() {
					exec([ 'src', 'del', s.id ]).then(function() {
						notify(_('已删除 ' + s.name));
						reloadSoon();
					}).catch(function(e) { notify(String(e.message || e), 'danger'); });
				}
			}, _('删除'));
			return E('tr', { 'class': 'tr' }, [
				E('td', { 'class': 'td' }, s.name),
				E('td', { 'class': 'td', 'style': 'word-break:break-all' }, s.api),
				E('td', { 'class': 'td' }, delBtn2)
			]);
		});
		var customTable = E('table', { 'class': 'table' }, [
			E('tr', { 'class': 'tr table-titles' }, [
				E('th', { 'class': 'th' }, _('名称')),
				E('th', { 'class': 'th' }, _('采集接口')),
				E('th', { 'class': 'th' }, _('操作'))
			])
		].concat(customRows.length ? customRows : [ E('tr', { 'class': 'tr' }, [
			E('td', { 'class': 'td', 'colspan': '3' }, _('还没有导入自定义源'))
		]) ]));


		return E('div', {}, [
			E('h2', {}, _('LibreTV 影视站')),
			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('运行状态')),
				statusTable,
				E('div', { 'class': 'cbi-page-actions' }, toggleBtn)
			]),
			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('登录保护')),
				E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, _('状态')),
					E('div', { 'class': 'cbi-value-field' }, [ toggleAuthBtn ])
				])
			]),
			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('账号管理')),
				userTable,
				E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, _('新增账号')),
					E('div', { 'class': 'cbi-value-field' }, [ newUser, ' ', newPass, ' ', addBtn ])
				]),
				E('p', { 'style': 'color:#666;font-size:90%' },
					_('每个账号有独立的观看记录与续播进度，互不可见。修改或删除账号会让该账号已登录的浏览器失效。登录页的「记住用户名和密码」只保存在访客自己的浏览器里。'))
			]),
			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('订阅源导入')),
				customTable,
				E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, _('订阅地址')),
					E('div', { 'class': 'cbi-value-field' }, [ subUrl, E('div', { 'style': 'margin-top:.4em' }, importUrlBtn) ])
				]),
				E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, _('粘贴订阅')),
					E('div', { 'class': 'cbi-value-field' }, [ subInput, E('div', { 'style': 'margin-top:.4em' }, importBtn) ])
				]),
				importBox,
				E('p', { 'style': 'color:#666;font-size:90%' },
					_('支持 TVBox 订阅（sites 里带 api.php 的采集接口）、或直接粘一行一个采集接口地址。导入后会出现在站点「设置 → 采集站点」里。注意：订阅地址本身要在路由器上能访问；如果路由器打不开该地址，请在能打开的设备上复制 JSON 内容后粘贴到这里。'))
			]),
			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('默认数据源')),
				E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, _('数据源')),
					E('div', { 'class': 'cbi-value-field' }, [ select, ' ', saveBtn ])
				])
			]),
			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('数据源连通性')),
				testBtn,
				resultBox
			]),
			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('说明')),
				E('p', {}, _('站点由 /cgi-bin/tv 网关分发，文件实际存放在 /srv/libtv/www，不在网站根目录下，未登录无法直接访问。')),
				E('p', {}, _('观看记录保存在 /etc/libtv/data/<账号>/history.tsv，最多保留 200 条，可在站点首页「继续观看」里续播。')),
				E('p', {}, _('修改默认数据源只对首次访问的浏览器生效；已访问过的浏览器会记住自己的选择，可在站点内右上角齿轮切换。'))
			])
		]);
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
