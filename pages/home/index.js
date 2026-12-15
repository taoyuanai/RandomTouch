// pages/home/index.js
const { createPage, nav } = require('../../lib/shared.js');
const core = require('../../lib/core.js');
const page = createPage('home');
Object.assign(page, {
  onLoad(options) {
    this.S = core.getS(); // 每页第一行，必写
    /* V6 · 自定义导航：状态栏高度 */
    const m = nav.metrics();
    this.setData({ statusBarHeight: m.statusBarHeight });
    core.ensureBoot()
      .then(() => {
      this.renderHome();
      this.handleLaunchOptions(options);
      this.setData({ booting: false });
    })
      .catch((err) => {
        /* 体验版（trial）保留可诊断信息；正式版（release）不展示技术细节 */
        const detail = (err && (err.detail || err.message || err.code)) || '';
        this.setData({
          bootError: true,
          booting: false,
          bootErrorDetail: core.RUNTIME === 'release' ? '' : String(detail).slice(0, 120),
        });
      });
  },
  onShow(options) {
    nav.syncTabBar(this, 'home');
    if (!this.S) return;
    this.S.lastActive = Date.now();
    if (!this.S.booted) return;
    const picked = this.consumePendingCat();
    core.syncOnShow().then(() => {
      this.renderHome();
      this.handleLaunchOptions(options);
      if (picked) wx.pageScrollTo({ selector: '#squareList', duration: 220 });
    });
  },
  onShareAppMessage() {
    return { title: '万物皆可抽一签 · 今日做点小事', path: '/pages/home/index' };
  },
  onShareTimeline() {
    return { title: '万物皆可抽一签 · 今日做点小事' };
  },
});
Page(page);
