export const defaultConfig = {
  appearance: "direct", // direct | popup
  language: "ar",
  title: "الدفع عند الاستلام",
  subtitle: "المرجو إدخال معلوماتك الخاصة بك",
  elements: [
    { id: "name",    type: "text",     label: "الاسم",    placeholder: "أدخل اسمك",      required: true,  visible: true },
    { id: "phone",   type: "phone",    label: "الهاتف",   placeholder: "أدخل رقم هاتفك", required: true,  visible: true },
    { id: "wilaya",  type: "wilaya",   label: "الولاية",  placeholder: "اختر الولاية",   required: true,  visible: true },
    { id: "commune", type: "commune",  label: "البلدية",  placeholder: "اختر البلدية",   required: true,  visible: true },
    { id: "address", type: "text",     label: "العنوان",  placeholder: "أدخل عنوانك",    required: false, visible: true },
    { id: "variant", type: "variant",  label: "المقاس",   required: true,  visible: true },
    { id: "quantity",type: "quantity", label: "الكمية",   required: true,  visible: true },
    { id: "note",    type: "textarea", label: "ملاحظة",   placeholder: "",               required: false, visible: false }
  ],
  design: {
    bg: "#ffffff",
    bgOpacity: 100,
    borderColor: "#e5e7eb",
    borderWidth: 1,
    radius: 8,
    shadow: 1,
    fieldRadius: 12,
    fieldBorder: 1,
    fieldHeight: 50,
    buttonColor: "#111111",
    buttonTextColor: "#ffffff"
  },
  button: { text: "اطلب الآن" },
  thankYou: {
    mode: "message", // shopify | page | whatsapp | message
    pageUrl: "",
    whatsappNumber: "",
    text: "تم استلام طلبك بنجاح، سنتصل بك قريبا"
  }
};