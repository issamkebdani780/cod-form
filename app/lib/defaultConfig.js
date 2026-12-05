// the kinds of answer the custom field can collect
export const CUSTOM_FIELD_TYPES = [
  "text",
  "textarea",
  "number",
  "select",
  "radio",
  "checkboxes",
  "checkbox",
  "image",
];

export const defaultConfig = {
  appearance: "direct", // direct | popup
  language: "ar",
  title: "الدفع عند الاستلام",
  subtitle: "المرجو إدخال معلوماتك الخاصة بك",
  elements: [
    {
      id: "name",
      type: "text",
      label: "الاسم",
      placeholder: "أدخل اسمك",
      required: true,
      visible: true,
    },
    {
      id: "phone",
      type: "phone",
      label: "الهاتف",
      placeholder: "أدخل رقم هاتفك",
      required: true,
      visible: true,
    },
    {
      id: "wilaya",
      type: "wilaya",
      label: "الولاية",
      placeholder: "اختر الولاية",
      required: true,
      visible: true,
    },
    {
      id: "commune",
      type: "commune",
      label: "البلدية",
      placeholder: "اختر البلدية",
      required: true,
      visible: true,
    },
    {
      id: "delivery",
      type: "delivery",
      label: "طريقة التوصيل",
      required: false,
      visible: true,
    },
    {
      id: "variant",
      type: "variant",
      label: "المقاس",
      required: true,
      visible: true,
    },
    {
      id: "quantity",
      type: "quantity",
      label: "الكمية",
      required: true,
      visible: true,
    },
    {
      // one extra field the merchant can rename (a note, a size, a gift message...)
      id: "custom",
      type: "text", // one of CUSTOM_FIELD_TYPES
      label: "معلومات إضافية",
      placeholder: "",
      options: [], // for select / radio / checkboxes
      optionsText: "", // the same list as typed in the builder, one per line
      required: false,
      visible: false,
    },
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
    buttonTextColor: "#ffffff",
  },
  button: { text: "اطلب الآن" },
  thankYou: {
    mode: "message", // message | page | whatsapp
    pageUrl: "",
    whatsappNumber: "",
    text: "تم استلام طلبك بنجاح، سنتصل بك قريبا",
  },
};