import 'package:flutter_test/flutter_test.dart';

import 'package:services_manager_mobile/main.dart';

void main() {
  testWidgets('App launches to My Day screen', (WidgetTester tester) async {
    await tester.pumpWidget(const ServicesManagerApp());
    await tester.pump();

    expect(find.text('My Day'), findsOneWidget);
  });
}
