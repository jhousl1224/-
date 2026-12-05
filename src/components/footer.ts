import { liunianYear, PRICE } from "../lib/pricing";

/** Site footer: contact email + purchase terms (required by 綠界 merchant review). */
export const CONTACT_EMAIL = "starself1224@gmail.com";

export function mountFooter(app: HTMLElement) {
  const footer = document.createElement("footer");
  footer.className = "site-footer";
  footer.id = "terms";
  footer.innerHTML = `
    <p class="site-footer__brand">星語所 StarSelf</p>
    <p class="site-footer__contact">
      <span class="zh">聯絡我們</span><span class="en">Contact</span>：
      <a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a>
    </p>
    <details class="site-footer__terms">
      <summary><span class="zh">購買須知與服務說明</span><span class="en">Purchase terms</span></summary>
      <div class="site-footer__body">
        <h3>商品內容與價格</h3>
        <ul>
          <li>尊榮全解鎖（命理議會＋深度報告解讀＋流年運勢）：NT$${PRICE.premium}（上市優惠至 2027/1/31，之後為 NT$${PRICE.premiumRegular}）</li>
          <li>命理議會解盤（三位 AI 命理師解盤、互評與主席整合報告，附專屬分享卡）：NT$${PRICE.council}</li>
          <li>深度報告解讀（感情、事業、適合的工作方向、財運、健康、家庭與現況分析，附「一盞明燈」方向指引）：NT$${PRICE.deep}</li>
          <li>${liunianYear()} 流年運勢・逐月解析（全年總論，感情、事業、財運、健康、家庭五大面向，十二個月重點與「這一年的明燈」）：NT$${PRICE.liunian}</li>
        </ul>
        <p>每份報告都由 AI 依你輸入的生辰命盤專屬撰寫，不是共用範本，因此每個人的內容都不同。以上皆為線上數位內容，付款完成後立即在本網頁顯示，不另寄送實體商品。輸入相同生辰資料，可在任何裝置重新開啟已購買的內容。</p>

        <h3>付款方式</h3>
        <p>透過綠界科技（ECPay）信用卡付款，本站不會取得或儲存你的信用卡資料。</p>

        <h3>退款說明</h3>
        <p>本服務為付款後立即提供的線上數位內容，於你點擊付款並同意本須知後開始提供，依法不適用七天猶豫期。若因系統問題未能取得已購買的內容，請來信 ${CONTACT_EMAIL} 並附上付款時間，我們會協助補發；確認無法提供時，將全額退款。</p>

        <h3>隱私</h3>
        <p>你輸入的生辰資料只用於排盤與產生報告，以及在不同裝置找回你已購買的內容；不會出售或提供給第三方。</p>

        <h3>內容聲明</h3>
        <p>本站內容依傳統命理整理，部分由 AI 產生，僅供參考與自我探索，不構成醫療、法律、財務或投資建議。</p>
      </div>
    </details>
    <p class="site-footer__copy">© ${new Date().getFullYear()} 星語所 StarSelf</p>
  `;
  app.appendChild(footer);

  // links to #terms (e.g. next to the buy button) open the terms panel
  const details = footer.querySelector("details")!;
  document.addEventListener("click", (e) => {
    const link = (e.target as HTMLElement).closest('a[href="#terms"]');
    if (link) details.open = true;
  });
}
