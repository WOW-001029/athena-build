'use strict';
'require view';
'require fs';
'require ui';

return view.extend({
	load: function () {
		return Promise.all([
			fs.exec('/usr/bin/libretvctl', ['ya']).catch(function (e) { return { stdout: String(e) }; }),
			fs.exec('/usr/bin/libretvctl', ['ya-user']).catch(function () { return { stdout: '' }; }),
			fs.exec('/usr/bin/libretvctl', ['ya-storage']).catch(function () { return { stdout: '' }; }),
			fs.exec('/usr/bin/libretvctl', ['ya-check']).catch(function () { return { stdout: '' }; }),
			fs.exec('/usr/bin/libretvctl', ['ya-pan-index']).catch(function () { return { stdout: '' }; }),
			fs.exec('/usr/bin/panctl', ['status']).catch(function () { return { stdout: '' }; }),
			fs.exec('/usr/bin/panctl', ['plugins']).catch(function () { return { stdout: '' }; }),
			fs.exec('/usr/bin/panctl', ['known']).catch(function () { return { stdout: '' }; })
		]);
	},

	render: function (data) {
		var self = this;
		var st = ((data[0] || {}).stdout || '').trim();
		var curUser = ((data[1] || {}).stdout || '').trim();
		var storages = ((data[2] || {}).stdout || '').trim().split('\n').filter(function (x) { return x.indexOf('|') > 0; });

		// 健康检测结果：OK|挂载点|驱动|说明 / BAD|挂载点|驱动|原因 / ALI|令牌|saved|none
		var checkLines = ((data[3] || {}).stdout || '').trim().split('\n').filter(function (x) { return x.indexOf('|') > 0; });
		var checkMap = {};
		var aliState = '';
		checkLines.forEach(function (l) {
			var f = l.split('|');
			if (f[0] === 'ALI') { aliState = f[2] || ''; return; }
			checkMap[f[1]] = { ok: f[0] === 'OK', reason: f[3] || '' };
		});
		// 网盘资源索引：ok|条数|更新时间
		var idxLine = ((data[4] || {}).stdout || '').trim();
		var ixF = idxLine.split('|');
		var ixOk = (ixF[0] === 'ok');
		var ixCount = ixF[1] || '0';
		var ixTime = ixF[2] || _('从未更新');

		// pansou 自建网盘搜索
		var pj = {};
		try { pj = JSON.parse(((data[5] || {}).stdout || '{}').trim() || '{}'); } catch (e) { pj = {}; }
		var panRunning = !!pj.running, panListen = !!pj.listening;
		var panSize = Math.round((Number(pj.sizeKB) || 0) / 102.4) / 10;
		var curPl = ((data[6] || {}).stdout || '').split(String.fromCharCode(10)).filter(function (x) { return x.trim(); });
		var knownPl = ((data[7] || {}).stdout || '').split(String.fromCharCode(10)).filter(function (x) { return x.trim(); });

		var badList = storages.filter(function (l) {
			var c = checkMap[l.split('|')[0]];
			return c && !c.ok;
		});

		var statusEl = E('em', {}, st || _('未知'));
		statusEl.style.color = /运行中|ok/.test(st) ? '#2e7d32' : '#c62828';

		var userEl = E('em', {}, curUser || _('未配置'));

		var userIn = E('input', { 'class': 'cbi-input-text', 'placeholder': _('新用户名（留空不改）'), 'style': 'width:190px' });
		var passIn = E('input', { 'class': 'cbi-input-text', 'type': 'password', 'placeholder': _('新密码（至少 4 位）'), 'style': 'width:190px' });
		var msgEl = E('span', { 'style': 'margin-left:8px' }, '');

		var shareIn = E('input', { 'class': 'cbi-input-text', 'placeholder': 'https://www.alipan.com/s/xxxxxx', 'style': 'width:330px' });
		var sharePwd = E('input', { 'class': 'cbi-input-text', 'placeholder': _('提取码（可选）'), 'style': 'width:110px' });
		var shareMsg = E('span', { 'style': 'margin-left:8px' }, '');

		var panIn = E('input', { 'class': 'cbi-input-text', 'placeholder': _('片名，例如：庆余年'), 'style': 'width:260px' });
		var panMsg = E('span', { 'style': 'margin-left:8px' }, '');
		var panBox = E('div', { 'style': 'margin-top:8px' }, _('输入片名搜索…'));

		function mountOne(url, title) {
			panMsg.textContent = _('挂载中…');
			panMsg.style.color = '#666';
			return fs.exec('/usr/bin/libretvctl', ['ya-share', url]).then(function (res) {
				var t = (res.stdout || '').trim();
				if (/^ok/.test(t)) {
					panMsg.textContent = _('已挂载：') + t.replace(/^ok\s*/, '') + _('（刷新本页可在存储表看到）');
					panMsg.style.color = '#2e7d32';
				} else {
					panMsg.textContent = t.replace(/^err\s*/, '') || _('挂载失败');
					panMsg.style.color = '#c62828';
				}
			}).catch(function (e) { panMsg.textContent = String(e); panMsg.style.color = '#c62828'; });
		}

		var panBtn = E('button', {
			'class': 'btn cbi-button cbi-button-action',
			'click': function () {
				var kw = (panIn.value || '').trim();
				if (!kw) { panMsg.textContent = _('请输入片名'); return; }
				panMsg.textContent = _('搜索中…');
				panMsg.style.color = '#666';
				return fs.exec('/usr/bin/libretvctl', ['ya-pan-search', kw, '40']).then(function (res) {
					var lines = ((res.stdout || '').trim() || '').split('\n').filter(function (x) { return x.indexOf('\t') > 0; });
					if (!lines.length) {
						panMsg.textContent = _('没有找到，换个别名或减少关键词试试');
						panMsg.style.color = '#c62828';
						panBox.innerHTML = '';
						return;
					}
					panMsg.textContent = _('找到 %d 条'.replace('%d', lines.length));
					panMsg.style.color = '#2e7d32';
					panBox.innerHTML = '';
					var tbl = E('table', { 'class': 'table' }, [
						E('tr', { 'class': 'tr table-titles' }, [
							E('th', { 'class': 'th' }, _('名称')),
							E('th', { 'class': 'th', 'style': 'width:90px' }, _('网盘')),
							E('th', { 'class': 'th', 'style': 'width:90px' }, _('操作'))
						])
					]);
					lines.forEach(function (l) {
						var f = l.split('\t');
						var name = f[0], pan = f[1], url = f[2];
						var act;
						if (pan === 'quark') {
							act = E('button', {
								'class': 'btn cbi-button cbi-button-add',
								'click': function (ev) {
									var btn = ev.currentTarget;
									btn.disabled = true;
									panMsg.style.color = '#1565c0';
									panMsg.textContent = _('正在转存到你的夸克网盘…');
									return fs.exec('/usr/sbin/ya-quark-save.sh', [url]).then(function (r) {
										var t = (r.stdout || '').trim();
										if (/^ok/.test(t)) {
											panMsg.style.color = '#2e7d32';
											panMsg.textContent = _('转存成功：') + t.replace(/^ok\s*/, '') + _('　→ 站点「网盘 → /夸克网盘」里即可播放');
										} else {
											panMsg.style.color = '#c62828';
											panMsg.textContent = t.replace(/^err\s*/, '') || _('转存失败');
										}
										btn.disabled = false;
									}).catch(function (e) {
										panMsg.style.color = '#c62828';
										panMsg.textContent = String(e);
										btn.disabled = false;
									});
								}
							}, _('转存'));
						} else {
							act = E('button', {
								'class': 'btn cbi-button cbi-button-add',
								'click': function () { return mountOne(url, name); }
							}, _('挂载'));
						}
						tbl.appendChild(E('tr', { 'class': 'tr' }, [
							E('td', { 'class': 'td' }, name),
							E('td', { 'class': 'td' }, pan),
							E('td', { 'class': 'td' }, act)
						]));
					});
					panBox.appendChild(tbl);
				}).catch(function (e) { panMsg.textContent = String(e); panMsg.style.color = '#c62828'; });
			}
		}, _('搜索'));

		function reload() {
			return self.load().then(function (d) {
				window.location.reload();
			});
		}

		var saveBtn = E('button', {
			'class': 'btn cbi-button cbi-button-apply',
			'click': function () {
				var u = (userIn.value || '').trim();
				var p = passIn.value || '';
				if (!u && !p) { msgEl.textContent = _('请填写新用户名或新密码'); msgEl.style.color = '#c62828'; return; }
				var args = (u && p) ? ['ya-auth', u, p] : (u ? ['ya-auth', u] : ['ya-auth', curUser, p]);
				msgEl.textContent = _('保存中…'); msgEl.style.color = '#666';
				return fs.exec('/usr/bin/libretvctl', args).then(function (res) {
					var t = (res.stdout || '').trim();
					if (res.code === 0 && /^ok/.test(t)) {
						msgEl.textContent = t.replace(/^ok\s*/, '');
						msgEl.style.color = '#2e7d32';
						userIn.value = ''; passIn.value = '';
						userEl.textContent = u || curUser;
					} else {
						msgEl.textContent = t.replace(/^err\s*/, '') || _('保存失败');
						msgEl.style.color = '#c62828';
					}
				}).catch(function (e) { msgEl.textContent = String(e); msgEl.style.color = '#c62828'; });
			}
		}, _('保存账号'));

		var addShareBtn = E('button', {
			'class': 'btn cbi-button cbi-button-add',
			'click': function () {
				var url = (shareIn.value || '').trim();
				if (!url) { shareMsg.textContent = _('请填写分享链接'); shareMsg.style.color = '#c62828'; return; }
				shareMsg.textContent = _('添加中…（首次浏览可能要 10 秒以上）'); shareMsg.style.color = '#666';
				return fs.exec('/usr/bin/libretvctl', ['ya-share', url, (sharePwd.value || '').trim()]).then(function (res) {
					var t = (res.stdout || '').trim();
					if (res.code === 0 && /^ok/.test(t)) {
						shareMsg.textContent = _('已挂载到 ') + t.replace(/^ok\s*/, '');
						shareMsg.style.color = '#2e7d32';
						shareIn.value = ''; sharePwd.value = '';
					} else {
						shareMsg.textContent = t.replace(/^err\s*/, '') || _('添加失败');
						shareMsg.style.color = '#c62828';
					}
				}).catch(function (e) { shareMsg.textContent = String(e); shareMsg.style.color = '#c62828'; });
			}
		}, _('添加分享'));

				var SAMPLE_BATCH = '';
		var batchTa = E('textarea', { 'rows': '6', 'style': 'width:100%;max-width:760px;font-family:monospace;font-size:12px',
			'placeholder': _('每行一个分享，支持三种写法；也支持 标题<TAB>链接<TAB>提取码') }, SAMPLE_BATCH);
		var batchMsg = E('div', { 'style': 'margin-top:6px' }, '');
		var batchBtn = E('button', {
			'class': 'btn cbi-button cbi-button-apply',
			'click': function () {
				var txt = batchTa.value || '';
				if (!txt.trim()) { batchMsg.textContent = _('请先粘贴分享合集'); batchMsg.style.color = '#c62828'; return; }
				batchMsg.textContent = _('导入中…（每个分享需要 2-10 秒，请稍候）'); batchMsg.style.color = '#666';
				return fs.write('/tmp/libtv_shares.txt', txt).then(function () {
					return fs.exec('/usr/bin/libretvctl', ['ya-share-batch', '/tmp/libtv_shares.txt']);
				}).then(function (res) {
					var t = (res.stdout || '').trim();
					batchMsg.textContent = '';
					batchMsg.appendChild(E('pre', { 'style': 'white-space:pre-wrap;font-size:12px;margin:0' }, t || _('（无输出）')));
					batchMsg.style.color = res.code === 0 ? '#2e7d32' : '#c62828';
				}).catch(function (e) { batchMsg.textContent = String(e); batchMsg.style.color = '#c62828'; });
			}
		}, _('导入这些分享'));

		var authBtn = E('a', { 'class': 'btn cbi-button cbi-button-action', 'href': 'http://' + (window.location.hostname || '192.168.100.1') + ':5244/@manage/storages', 'target': '_blank' }, _('打开扫码授权页'));
		var browseBtn = E('a', { 'class': 'btn cbi-button cbi-button-action', 'href': '/cgi-bin/tv/ya/', 'target': '_blank' }, _('打开小雅网盘（浏览播放）'));

		function mkCred(kind, label) {
			var inp = E('input', { 'class': 'cbi-input-text', 'type': 'password', 'style': 'width:420px', 'placeholder': _('粘贴 Cookie 整行') });
			var msg = E('span', { 'style': 'margin-left:8px' }, '');
			var btn = E('button', {
				'class': 'btn cbi-button cbi-button-apply',
				'click': function () {
					var v = (inp.value || '').trim();
					if (!v) { msg.textContent = _('请先粘贴 Cookie'); msg.style.color = '#c62828'; return; }
					msg.textContent = _('保存中…'); msg.style.color = '#666';
					return fs.exec('/usr/bin/libretvctl', ['ya-cred', kind, v]).then(function (res) {
						var t = (res.stdout || '').trim();
						msg.textContent = t.replace(/^ok\s*/, '') || _('已保存');
						msg.style.color = res.code === 0 ? '#2e7d32' : '#c62828';
						if (res.code === 0) inp.value = '';
					}).catch(function (e) { msg.textContent = String(e); msg.style.color = '#c62828'; });
				}
			}, _('保存' + label + ' Cookie'));
			return { inp: inp, msg: msg, btn: btn };
		}
		var _qk = mkCred('quark', '夸克');
		var _bd = mkCred('baidu', '百度');
		var qkIn = _qk.inp, qkMsg = _qk.msg, qkBtn = _qk.btn;
		var bdIn = _bd.inp, bdMsg = _bd.msg, bdBtn = _bd.btn;

		function mkToken() {
			var inp = E('input', { 'class': 'cbi-input-text', 'type': 'password', 'style': 'width:420px', 'placeholder': _('粘贴 refresh_token') });
			var msg = E('span', { 'style': 'margin-left:8px' }, '');
			var btn = E('button', {
				'class': 'btn cbi-button cbi-button-apply',
				'click': function () {
					var v = (inp.value || '').trim();
					if (!v) { msg.textContent = _('请先粘贴 refresh_token'); msg.style.color = '#c62828'; return; }
					msg.textContent = _('创建中…'); msg.style.color = '#666';
					return fs.exec('/usr/bin/libretvctl', ['ya-ali-token', v]).then(function (res) {
						var t = (res.stdout || '').trim();
						msg.textContent = t.replace(/^ok\s*/, '') || _('已完成');
						msg.style.color = /^ok/.test(t) ? '#2e7d32' : '#c62828';
						if (/^ok/.test(t)) inp.value = '';
					}).catch(function (e) { msg.textContent = String(e); msg.style.color = '#c62828'; });
				}
			}, _('保存并创建阿里云盘'));
			return { inp: inp, msg: msg, btn: btn };
		}
		var _al = mkToken();
		var alIn = _al.inp, alMsg = _al.msg, alBtn = _al.btn;

		var aliTestMsg = E('span', { 'style': 'margin-left:8px;color:#666' }, '');
		var aliTestBtn = E('button', {
			'class': 'btn cbi-button cbi-button-apply',
			'click': function () {
				aliTestMsg.textContent = _('检测中…（约 3 秒）');
				aliTestMsg.style.color = '#666';
				return fs.exec('/usr/bin/libretvctl', ['ya-ali-test']).then(function (res) {
					var t = ((res || {}).stdout || '').trim();
					if (/^ok/.test(t)) {
						aliTestMsg.textContent = t.replace(/^ok\s*/, '');
						aliTestMsg.style.color = '#2e7d32';
					} else {
						aliTestMsg.textContent = t.replace(/^(err|bad|warn)\s*/, '') || _('检测失败');
						aliTestMsg.style.color = /^ok/.test(t) ? '#2e7d32' : '#c62828';
					}
				}).catch(function (e) { aliTestMsg.textContent = String(e); aliTestMsg.style.color = '#c62828'; });
			}
		}, _('检测令牌'));

		var rows = storages.map(function (line) {
			var f = line.split('|');
			var delBtn = (/^\/分享/.test(f[0]) || true) ? E('button', {
				'class': 'btn cbi-button cbi-button-remove',
				'click': function () {
					if (!confirm(_('确定删除存储 ') + f[0] + ' ?（不影响网盘里的文件）')) return;
					return fs.exec('/usr/bin/libretvctl', ['ya-storage-del', f[3]]).then(reload);
				}
			}, _('删除')) : '';
			return E('tr', { 'class': 'tr' }, [
				E('td', { 'class': 'td' }, f[0] || '-'),
				E('td', { 'class': 'td' }, f[1] || '-'),
				E('td', { 'class': 'td' }, (function () {
					var c = checkMap[f[0]];
					if (!c) return E('span', {}, /work/.test(f[2] || '') ? _('正常') : (f[2] || '-'));
					if (c.ok) return E('span', { 'style': 'color:#2e7d32' }, _('✓ 正常'));
					return E('span', { 'style': 'color:#c62828', 'title': c.reason }, '✗ ' + (c.reason || _('不可用')));
				})()),
				E('td', { 'class': 'td' }, delBtn)
			]);
		});

		var host = (window.location.hostname || '192.168.100.1');

		return E('div', {}, [
			E('h2', {}, _('小雅网盘')),
			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('运行状态')),
				E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, _('服务状态')),
					E('div', { 'class': 'cbi-value-field' }, [statusEl])
				]),
				E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, _('管理台')),
					E('div', { 'class': 'cbi-value-field' }, [
						E('a', { 'href': 'http://' + host + ':5244', 'target': '_blank' }, _('打开 Alist 管理台')),
						' ',
						E('span', { 'style': 'color:#888;font-size:90%' }, _('（添加网盘授权、查看全部设置）'))
					])
				]),
				E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, _('网盘账号')),
					E('div', { 'class': 'cbi-value-field' }, [userEl])
				]),
				E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, _('修改账号')),
					E('div', { 'class': 'cbi-value-field' }, [userIn, ' ', passIn, ' ', saveBtn, msgEl])
				])
			]),
			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('扫码授权 / 浏览')),
				E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, _('令牌检测')),
					E('div', { 'class': 'cbi-value-field' }, [aliTestBtn, ' ', aliTestMsg,
						E('div', { 'style': 'color:#888;font-size:90%' },
							_('用阿里云接口真实校验一次 refresh_token 是否还有效（会临时建一个测试存储再删掉）。')),
						authBtn ? E('div', { 'style': 'margin-top:4px' }, [authBtn]) : ''])
				]),
				E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, _('浏览播放')),
					E('div', { 'class': 'cbi-value-field' }, [browseBtn, ' ',
						E('span', { 'style': 'color:#888;font-size:90%' }, _('（独立页面，和影视站分开）'))])
				])
			]),
			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('分享合集导入')),
				E('p', { 'style': 'color:#666;font-size:90%' },
					_('把别人整理的网盘分享合集（一行一个，或带提取码）粘进来，点导入即可批量挂载；挂载后在小雅网盘页面里就能直接浏览播放。')),
				batchTa,
				E('div', { 'style': 'margin-top:8px' }, [batchBtn]),
				batchMsg
			]),
			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('网盘资源搜索（自动嗅探）')),
				E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, _('资源索引')),
					E('div', { 'class': 'cbi-value-field' }, [
						E('em', { 'style': ixOk ? 'color:#2e7d32' : 'color:#c62828' },
							ixOk ? ('%d 条，更新于 %s'.replace('%d', ixCount).replace('%s', ixTime)) : _('还没有索引')),
						' ',
						E('button', {
							'class': 'btn cbi-button cbi-button-action',
							'click': function () {
								panMsg.textContent = _('正在后台更新索引（约 1 到 2 分钟）…');
								panMsg.style.color = '#666';
								return fs.exec('/usr/bin/libretvctl', ['ya-pan-index', 'refresh']).then(function () {
									panMsg.textContent = _('已开始更新，一分钟后点本页「刷新」查看条数');
									panMsg.style.color = '#2e7d32';
								});
							}
						}, _('更新索引'))
					])
				]),
				E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, _('搜索资源')),
					E('div', { 'class': 'cbi-value-field' }, [
						panIn, ' ', panBtn, ' ', panMsg
					])
				]),
				panBox,
				E('p', { 'style': 'color:#666;font-size:90%' },
					_('索引每天自动从公开维护的网盘资源合集同步一次（只收集分享链接，不下载内容）。夸克分享点「转存」会自动存进你自己的夸克网盘（88VIP 速度最快）；阿里云盘 / 百度的分享点「挂载」即可直接播放。'))
			]),
			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('一键授权（粘贴凭证即可）')),
				E('p', { 'style': 'color:#666;font-size:90%' },
					_('三种网盘都只需要粘一段凭证，粘完点按钮就自动建好存储，不用再进 Alist 填一堆表单。')),
				E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, _('阿里云盘')),
					E('div', { 'class': 'cbi-value-field' }, [
						alIn, ' ', alBtn, alMsg,
						E('div', { 'style': 'color:#666;font-size:88%;margin-top:4px' },
							_('Edge 取法：登录 www.alipan.com → F12 → 「应用程序/Application」→ 左侧「本地存储/Local Storage」→ 点 https://www.alipan.com → 找到 token 项 → 展开复制 refresh_token 的值（长串十六进制）。'))
					])
				]),
				E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, _('夸克网盘')),
					E('div', { 'class': 'cbi-value-field' }, [
						qkIn, ' ', qkBtn, qkMsg,
						E('div', { 'style': 'color:#666;font-size:88%;margin-top:4px' },
							_('Edge 取法：登录 pan.quark.cn → F12 → 「网络/Network」→ F5 刷新 → 点任意一条请求 → 「请求标头/Request Headers」→ Cookie 行右键「复制值」。粘 “Cookie: …” 整行也行。'))
					])
				]),
				E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, _('百度网盘')),
					E('div', { 'class': 'cbi-value-field' }, [
						bdIn, ' ', bdBtn, bdMsg,
						E('div', { 'style': 'color:#666;font-size:88%;margin-top:4px' },
							_('Edge 取法：登录 pan.baidu.com → F12 → 「网络/Network」→ F5 刷新 → 点任意请求 → 「请求标头」→ 复制 Cookie 的值（需含 BDUSS）。'))
					])
				])
			]),
			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('凭证获取步骤（Edge 浏览器）')),
				E('ol', { 'style': 'margin:0 0 0 18px;line-height:1.9;font-size:93%' }, [
					E('li', {}, _('用 Edge 打开对应网盘网页并登录（阿里云盘 www.alipan.com / 夸克 pan.quark.cn / 百度 pan.baidu.com）。')),
					E('li', {}, _('按 F12（或 Ctrl+Shift+I）打开开发者工具。')),
					E('li', {}, _('切到「网络 / Network」标签，按 F5 刷新页面，让请求列表里有内容。')),
					E('li', {}, _('点列表里任意一条请求（第一条 www.xxx.com 即可），右侧选「标头 / Headers」。')),
					E('li', {}, _('在「请求标头 / Request Headers」找到 Cookie 一行，右键 →「复制值 / Copy value」。')),
					E('li', {}, _('回到本页，粘到对应网盘输入框 → 点右边按钮保存。')),
					E('li', {}, _('阿里云盘例外：不用 Cookie。F12 →「应用程序 / Application」→「本地存储 / Local Storage」→ 点 https://www.alipan.com → 找 token → 展开复制 refresh_token 的值。'))
				]),
				E('p', { 'style': 'color:#888;font-size:88%' },
					_('Cookie 就是账号临时凭证，只存在路由器本机 /etc/libtv/ya.conf（600 权限），不会上传任何地方；网盘退出登录或改密码后 Cookie 失效，重新复制一次即可。'))
			]),
			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('网盘存储')),
				E('table', { 'class': 'table' }, [
					E('tr', { 'class': 'tr table-titles' }, [
						E('th', { 'class': 'th' }, _('挂载路径')),
						E('th', { 'class': 'th' }, _('驱动')),
						E('th', { 'class': 'th' }, _('状态')),
						E('th', { 'class': 'th' }, _('操作'))
					])
				].concat(rows.length ? rows : [E('tr', { 'class': 'tr' }, [
					E('td', { 'class': 'td', 'colspan': '4' }, _('还没有存储'))
				])])),
				E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, _('添加网盘分享')),
					E('div', { 'class': 'cbi-value-field' }, [shareIn, ' ', sharePwd, ' ', addShareBtn, shareMsg])
				]),
				E('p', { 'style': 'color:#666;font-size:90%' },
					_('支持阿里云盘（www.alipan.com/s/…）、夸克（pan.quark.cn/s/…）、百度网盘分享链接。添加后会出现在站点「网盘」页的「分享」目录里，可直接播放。阿里云盘分享需要先在上面「一键授权」里保存 refresh_token（授权是全局的，所有本站账号共用）。'))
			]),
			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('健康检测')),
				E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, _('阿里云盘令牌')),
					E('div', { 'class': 'cbi-value-field' }, [
						E('em', { 'style': aliState === 'saved' ? 'color:#2e7d32' : 'color:#c62828' },
							aliState === 'saved' ? _('已保存') : _('未保存'))
					])
				]),
				E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, _('存储检测')),
					E('div', { 'class': 'cbi-value-field' }, [
						badList.length
							? E('div', { 'style': 'color:#c62828;margin-bottom:6px' },
								_('有 %d 个存储不可用，已在上面标红。常见原因：分享链接过期 / 令牌失效 / Cookie 过期。').replace('%d', badList.length))
							: E('div', { 'style': 'color:#2e7d32;margin-bottom:6px' }, _('全部存储可用')),
						E('button', {
							'class': 'btn cbi-button cbi-button-neutral',
							'click': function () { return reload(); }
						}, _('重新检测')),
						E('div', { 'style': 'color:#666;font-size:88%;margin-top:6px' },
							_('检测方式：逐个存储读取根目录一次。分享过期通常显示 “share_link cannot be found”，令牌失效会提示 login/token 相关错误。'))
					])
				])
			]),
			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('网盘搜索（pansou 自建实例）')),
				E('div', { 'class': 'cbi-section-node' }, [
					E('div', { 'class': 'cbi-value' }, [
						E('label', { 'class': 'cbi-value-title' }, _('运行状态')),
						E('div', { 'class': 'cbi-value-field' }, [
							E('span', { 'class': 'ifacebadge' + (panRunning ? ' active' : '') }, panRunning ? _('运行中') : _('已停止')),
							E('span', { 'style': 'margin-left:10px;color:#666' },
								(panListen ? _('端口 8888 已监听（仅本机）') : _('端口未监听')) + ' · ' + _('磁盘 %s MB').replace('%s', String(panSize))),
							E('button', {
								'class': 'btn cbi-button cbi-button-action',
								'style': 'margin-left:12px',
								'click': function () {
									return fs.exec('/usr/bin/panctl', ['restart']).then(function () { return location.reload(); });
								}
							}, _('重启')),
							E('button', {
								'class': 'btn cbi-button cbi-button-negative',
								'style': 'margin-left:8px',
								'click': function () {
									if (!confirm(_('确定清空网盘搜索缓存？'))) return;
									return fs.exec('/usr/bin/panctl', ['clear-cache']).then(function () { return location.reload(); });
								}
							}, _('清空缓存'))
						])
					]),
					E('div', { 'class': 'cbi-value' }, [
						E('label', { 'class': 'cbi-value-title' }, _('启用的插件')),
						E('div', { 'class': 'cbi-value-field' }, [
							E('div', { 'style': 'max-height:260px;overflow:auto;border:1px solid #ddd;border-radius:4px;padding:8px;display:flex;flex-wrap:wrap;gap:6px 16px' },
								knownPl.map(function (nm) {
									var cb = E('input', { 'type': 'checkbox', 'value': nm, 'class': 'panpl' });
									if (curPl.indexOf(nm) >= 0) cb.checked = true;
									return E('label', { 'style': 'display:inline-flex;align-items:center;gap:4px;font-size:94%' }, [cb, E('span', {}, nm)]);
								})
							),
							E('button', {
								'class': 'btn cbi-button cbi-button-save',
								'style': 'margin-top:8px',
								'click': function () {
									var sel = [];
									document.querySelectorAll('input.panpl').forEach(function (c) { if (c.checked) sel.push(c.value); });
									if (!sel.length) { alert(_('至少选一个插件')); return; }
									return fs.exec('/usr/bin/panctl', ['set-plugins', sel.join(',')]).then(function () { return location.reload(); });
								}
							}, _('保存插件并重启')),
							E('div', { 'style': 'color:#666;font-size:88%;margin-top:6px' },
								_('插件越多搜到的来源越多，但单次搜索更慢。当前 %s 个启用。').replace('%s', String(curPl.length)))
						])
					])
				])
			]),
			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('说明')),
				E('p', {}, _('Alist 常驻监听 5244 端口，配置与数据库存放在 /srv/alist/data，开机自启（/etc/init.d/alist）。')),
				E('p', {}, _('小雅网盘是独立服务（后台菜单「服务 → 小雅网盘」+ 独立页面 /cgi-bin/tv/ya/），与影视站分开；播放地址由 Alist 签发，视频由网盘 CDN 直连，不占路由器带宽。')),
				E('p', {}, _('观看记录仍按本站账号隔离（历史里记作 ya:<路径>）。'))
			])
		]);
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
