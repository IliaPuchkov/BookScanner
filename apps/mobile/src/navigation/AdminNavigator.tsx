import React from "react";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { Pressable } from "react-native";
import { AppText } from '../components/AppText';
import { DashboardScreen } from "../screens/admin/Dashboard";
import { UserManagementScreen } from "../screens/admin/UserManagement";
import { StatisticsScreen } from "../screens/admin/Statistics";
import { BookDatabaseScreen } from "../screens/admin/BookDatabase";
import { PendingReviewScreen } from "../screens/admin/PendingReview";
import { ProductDetailScreen } from "../screens/admin/ProductDetail";
import { SettingsScreen } from "../screens/operator/SettingsScreen";
import { ProfileScreen } from "../screens/ProfileScreen";
import { CardsListScreen } from "../screens/operator/CardsList";
import { CreateCardScreen } from "../screens/operator/CreateCard";
import { CardDetailScreen } from "../screens/operator/CardDetail";
import { PhotoUploadScreen } from "../screens/operator/PhotoUpload";
import ImportFromOzonScreen from "../screens/admin/ImportFromOzonScreen";
import { OzonStoresScreen } from "../screens/admin/OzonStoresScreen";
import OzonSyncScreen from "../screens/admin/OzonSyncScreen";
import { ErrorsScreen } from "../screens/admin/ErrorsScreen";
import { DuplicatesScreen } from "../screens/admin/DuplicatesScreen";
import { UnderpricedScreen } from "../screens/admin/UnderpricedScreen";
import { CopiesScreen } from "../screens/admin/CopiesScreen";
import { LibraryScreen } from "../screens/admin/LibraryScreen";
import { HashtagRulesScreen } from "../screens/admin/HashtagRulesScreen";
import { ExportScreen } from "../screens/admin/ExportScreen";
import { PriceFormulaScreen } from "../screens/admin/PriceFormulaScreen";
import { AiPromptScreen } from "../screens/admin/AiPromptScreen";
import { AiModelScreen } from "../screens/admin/AiModelScreen";
import { MaintenanceScreen } from "../screens/admin/MaintenanceScreen";
import { OzonContentScreen } from "../screens/admin/OzonContentScreen";
import { CardDefaultsScreen } from "../screens/admin/CardDefaultsScreen";
import { OzonPayloadScreen } from "../screens/admin/OzonPayloadScreen";

export type AdminMainStackParamList = {
  Dashboard: undefined;
  UserManagement: undefined;
  Statistics: undefined;
  BookDatabase: { filterStatus?: string } | undefined;
  PendingReview: undefined;
  PhotoUpload: { bookId: string };
  CreateCard: { boxId?: string; sessionId?: string } | undefined;
  ProductDetail: { bookId: string; editable?: boolean };
  Errors: undefined;
  Duplicates: undefined;
  Copies: undefined;
  Underpriced: undefined;
  Library: undefined;
};

export type AdminCardCreationParamList = {
  PendingReview: undefined;
  CardsList: undefined;
  CreateCard: { boxId?: string; sessionId?: string } | undefined;
  CardDetail: { bookId: string; editable?: boolean };
  PhotoUpload: { bookId: string };
  ProductDetail: { bookId: string; editable?: boolean };
};

const MainStack = createNativeStackNavigator<AdminMainStackParamList>();
const Tab = createBottomTabNavigator();
const CardStack = createNativeStackNavigator<AdminCardCreationParamList>();
const SettingsStack = createNativeStackNavigator();
const ProfileStack = createNativeStackNavigator();

const stackScreenOptions = ({ navigation }: { navigation: any }) => ({
  headerStyle: { backgroundColor: "#1976D2" } as const,
  headerTintColor: "#fff",
  headerTitleStyle: { fontWeight: "600" as const },
  headerBackVisible: false,
  headerLeft: ({ canGoBack }: { canGoBack?: boolean }) =>
    canGoBack ? (
      <Pressable
        onPress={() => navigation.goBack()}
        android_ripple={{ color: "transparent", borderless: true }}
        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        style={{
          width: 44,
          height: 44,
          backgroundColor: "#1976D2",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <AppText style={{ color: "#fff", fontSize: 32 }}>‹</AppText>
      </Pressable>
    ) : null,
});

function MainStackScreen() {
  return (
    <MainStack.Navigator screenOptions={stackScreenOptions}>
      <MainStack.Screen
        name="Dashboard"
        component={DashboardScreen}
        options={{ title: "Панель управления" }}
      />
      <MainStack.Screen
        name="Statistics"
        component={StatisticsScreen}
        options={{ title: "Статистика" }}
      />
      <MainStack.Screen
        name="BookDatabase"
        component={BookDatabaseScreen}
        options={{ title: "База книг" }}
      />
      <MainStack.Screen
        name="PendingReview"
        component={PendingReviewScreen}
        options={{ title: "Ожидают проверки" }}
      />

      <MainStack.Screen
        name="PhotoUpload"
        component={PhotoUploadScreen}
        options={{ title: "Фото" }}
      />
      <MainStack.Screen
        name="ProductDetail"
        component={ProductDetailScreen}
        options={{ title: "Товар" }}
      />
      <MainStack.Screen
        name="Errors"
        component={ErrorsScreen}
        options={{ title: "Ошибки" }}
      />
      <MainStack.Screen
        name="Duplicates"
        component={DuplicatesScreen}
        options={{ title: "На проверке: Копии" }}
      />
      <MainStack.Screen
        name="Copies"
        component={CopiesScreen}
        options={{ title: "Копии" }}
      />
      <MainStack.Screen
        name="Underpriced"
        component={UnderpricedScreen}
        options={{ title: "Заниженная цена" }}
      />
      <MainStack.Screen
        name="Library"
        component={LibraryScreen}
        options={{ title: "Домашняя книга" }}
      />
    </MainStack.Navigator>
  );
}

function CardsStack() {
  return (
    <CardStack.Navigator
      screenOptions={({ navigation }) => ({
        headerStyle: { backgroundColor: "#1976D2" },
        headerTintColor: "#fff",
        headerTitleStyle: { fontWeight: "600" },
        headerBackVisible: false,
        headerLeft: ({ canGoBack }) =>
          canGoBack ? (
            <Pressable
              onPress={() => navigation.goBack()}
              android_ripple={{ color: "transparent", borderless: true }}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              style={{
                width: 44,
                height: 44,
                backgroundColor: "#1976D2",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <AppText style={{ color: "#fff", fontSize: 32 }}>‹</AppText>
            </Pressable>
          ) : null,
      })}
    >
      <CardStack.Screen
        name="PendingReview"
        component={PendingReviewScreen}
        options={{ title: "Ожидают проверки" }}
      />
      <CardStack.Screen
        name="ProductDetail"
        component={ProductDetailScreen}
        options={{ title: "Товар" }}
      />
      <CardStack.Screen
        name="CardsList"
        component={CardsListScreen}
        options={{ title: "Мои карточки" }}
      />
      <CardStack.Screen
        name="CreateCard"
        component={CreateCardScreen}
        options={{ title: "Новая карточка" }}
      />
      <CardStack.Screen
        name="CardDetail"
        component={CardDetailScreen}
        options={{ title: "Карточка" }}
      />
      <CardStack.Screen
        name="PhotoUpload"
        component={PhotoUploadScreen}
        options={{ title: "Фото" }}
      />
    </CardStack.Navigator>
  );
}

function ProfileStackScreen() {
  return (
    <ProfileStack.Navigator screenOptions={stackScreenOptions}>
      <ProfileStack.Screen
        name="Profile"
        component={ProfileScreen}
        options={{ title: "Профиль" }}
      />
    </ProfileStack.Navigator>
  );
}

function SettingsStackScreen() {
  return (
    <SettingsStack.Navigator screenOptions={stackScreenOptions}>
      <SettingsStack.Screen
        name="Settings"
        component={SettingsScreen}
        options={{ title: "Настройки" }}
      />
      <SettingsStack.Screen
        name="UserManagement"
        component={UserManagementScreen}
        options={{ title: "Управление пользователями" }}
      />
      <SettingsStack.Screen
        name="OzonStores"
        component={OzonStoresScreen}
        options={{ title: "Магазины Ozon" }}
      />
      <SettingsStack.Screen
        name="ImportFromOzon"
        component={ImportFromOzonScreen}
        options={{ title: "Импорт с Озона" }}
      />
      <SettingsStack.Screen
        name="HashtagRules"
        component={HashtagRulesScreen}
        options={{ title: "Правила хэштегов" }}
      />
      <SettingsStack.Screen
        name="Export"
        component={ExportScreen}
        options={{ title: "Выгрузка в Excel" }}
      />
      <SettingsStack.Screen
        name="OzonSync"
        component={OzonSyncScreen}
        options={{ title: "Сверка с Озоном" }}
      />
      <SettingsStack.Screen
        name="PriceFormula"
        component={PriceFormulaScreen}
        options={{ title: "Формула цены" }}
      />
      <SettingsStack.Screen
        name="AiPrompt"
        component={AiPromptScreen}
        options={{ title: "AI-промпт" }}
      />
      <SettingsStack.Screen
        name="AiModel"
        component={AiModelScreen}
        options={{ title: "Модель ИИ" }}
      />
      <SettingsStack.Screen
        name="Maintenance"
        component={MaintenanceScreen}
        options={{ title: "Технические работы" }}
      />
      <SettingsStack.Screen
        name="OzonContent"
        component={OzonContentScreen}
        options={{ title: "Доп. контент на Ozon" }}
      />
      <SettingsStack.Screen
        name="CardDefaults"
        component={CardDefaultsScreen}
        options={{ title: "Значения по умолчанию" }}
      />
      <SettingsStack.Screen
        name="OzonPayload"
        component={OzonPayloadScreen}
        options={{ title: "Сборка карточки Ozon" }}
      />
    </SettingsStack.Navigator>
  );
}

function TabIcon({ label }: { label: string }) {
  return <AppText style={{ fontSize: 14 }}>{label}</AppText>;
}

export function AdminNavigator() {
  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: "#1976D2",
        tabBarInactiveTintColor: "#999",
        tabBarLabelStyle: { fontSize: 10 },
      }}
    >
      <Tab.Screen
        name="MainTab"
        component={MainStackScreen}
        options={{
          tabBarLabel: "Главная",
          tabBarIcon: () => <TabIcon label="📊" />,
        }}
      />
      <Tab.Screen
        name="CardCreationTab"
        component={CardsStack}
        options={{
          tabBarLabel: "Карточки",
          tabBarIcon: () => <TabIcon label="✏️" />,
          headerShown: false,
        }}
      />
      <Tab.Screen
        name="SettingsTab"
        component={SettingsStackScreen}
        options={{
          tabBarLabel: "Настройки",
          tabBarIcon: () => <TabIcon label="⚙️" />,
        }}
      />
      <Tab.Screen
        name="ProfileTab"
        component={ProfileStackScreen}
        options={{
          tabBarLabel: "Профиль",
          tabBarIcon: () => <TabIcon label="👤" />,
          headerShown: false,
        }}
      />
    </Tab.Navigator>
  );
}
